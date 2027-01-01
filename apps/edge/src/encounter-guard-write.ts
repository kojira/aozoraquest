/**
 * 遭遇の戦いの記録 (battleGuard) を、応答の後に書く (D-MOVE-PERF-001)。
 *
 * 遭遇の 1 歩は、記録を書き終えるまで返事をしていなかった (既存の記録を読む ~160ms + 書く ~180ms、
 * dev で実測)。戦闘の画面は記録が無くても出せるので、遭遇を先に返し、記録は `ctx.waitUntil` で書く。
 *
 * 守ること (やり直し不可・二重報酬なし は今までどおり):
 * - 書き方は今までと同じ CAS (既存が無ければ「無いときだけ作る」、孤立した記録はその CID を期待して置き換え)。
 *   同じ人の遭遇が 2 つ同時に来ても、通るのは 1 つだけ。
 * - ターンを解くのも報酬を出すのも、記録を読んで CAS で進める/消すときだけ (battle-resolver の handleTurn)。
 *   記録が書けていない戦闘は、ターンが解けない = 報酬も出ない。
 * - 最初のターン (turn 0) は記録が見えるまで待つ。同じ isolate なら書き込みを直接待ち、
 *   別の isolate なら少し間をおいて読み直す。それでも無ければ今までどおり 409 (画面は読み直す)。
 * リクエストの外 (テストの直呼び) では今までどおりその場で書き終えてから返す。
 * サーバーのトークンが切れている・切れそうなときもその場で書く (D-MOVE-PERF-002)。応答の後の失敗は
 * 画面に届かず、遊べない戦闘が出るため。失敗は遭遇の失敗になり、移動の返事は encounterFailed のまま。
 */
import type { BattleState } from '@aozoraquest/core';
import { readGuard, createGuard, advanceGuard, deleteGuard } from './battle-guard';
import type { GameStateEnv } from './game-state';
import { defer } from './request-defer';
import { cachedGuardFor, forgetGuard } from './battle-guard-cache';
import { serverTokenExpiresAt } from './oauth-store';
import type { Guard, SealedMeta } from './battle-encounter';

/** この isolate で書いている途中の記録 (DID ごと)。 */
const pending = new Map<string, { battleId: string; done: Promise<void> }>();

/** 別の isolate の書き込みを待つときの、読み直しの間隔と回数 (合計 2 秒)。 */
const RETRY_MS = 200;
const RETRIES = 10;

/** トークンの残りがこれより短ければ、応答の後に回さない (秒)。 */
const DEFER_TOKEN_MARGIN_SEC = 60;

async function tokenLastsForDeferredWrite(env: GameStateEnv, now: number): Promise<boolean> {
  const expiresAt = env.OAUTH_TOKENS ? await serverTokenExpiresAt(env.OAUTH_TOKENS) : null;
  return expiresAt !== null && now < expiresAt - DEFER_TOKEN_MARGIN_SEC;
}

async function write(env: GameStateEnv, now: number, guard: Guard): Promise<void> {
  // 読んだ後に別の遭遇がガードを作った/置き換えたら InvalidSwap (二重戦闘を作らせない)。
  const existing = await readGuard<SealedMeta, BattleState>(env, guard.did);
  if (existing) await advanceGuard(env, now, guard, existing.cid);
  else await createGuard(env, now, guard);
}

/** 遭遇の記録を書く。リクエストの中なら応答の後に書き、すぐ返る。 */
export async function writeEncounterGuard(env: GameStateEnv, now: number, guard: Guard): Promise<void> {
  if (!(await tokenLastsForDeferredWrite(env, now))) return write(env, now, guard);
  const work = write(env, now, guard);
  const done = work.catch((e) => { console.error('encounter guard write failed (最初のターンは 409 になる)', e); });
  pending.set(guard.did, { battleId: guard.battleId, done });
  void done.finally(() => { if (pending.get(guard.did)?.done === done) pending.delete(guard.did); });
  if (defer(done)) return;
  await work;
}

/** ターンを解く前に記録を読む。turn 0 で記録がまだ見えなければ、書き終わるのを待つ。 */
export async function readGuardForTurn(env: GameStateEnv, did: string, battleId: string, turn: number) {
  await pending.get(did)?.done;
  // この isolate が書いた記録がそのターンのものなら、読まずに使う (D-TURN-PERF-001)。古ければ書くときの CAS で落ちる。
  const cached = cachedGuardFor<SealedMeta, BattleState>(did, battleId, turn);
  if (cached) return cached;
  let g = await readGuard<SealedMeta, BattleState>(env, did);
  for (let i = 0; turn === 0 && g?.guard.battleId !== battleId && i < RETRIES; i++) {
    await new Promise((r) => setTimeout(r, RETRY_MS));
    g = await readGuard<SealedMeta, BattleState>(env, did);
  }
  return g;
}

/** いまの戦いを捨てる (節目の適用・戻す。D-BOOKMARK-001)。応答の後に書いている途中の記録も、書き終わりを待って消す。 */
export async function clearBattle(env: GameStateEnv, did: string, now: number): Promise<void> {
  await pending.get(did)?.done;
  const g = await readGuard(env, did);
  if (g) await deleteGuard(env, now, did, g.cid, { goneOk: true });
  else forgetGuard(did);
}
