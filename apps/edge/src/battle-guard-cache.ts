/**
 * 戦いの記録 (battleGuard) を、書いた isolate が覚えておく (D-TURN-PERF-001, #1127)。
 *
 * ターンのたびに、直前に自分で書いた記録を PDS から読み直していた (dev で 160〜510ms)。
 * 書けたら (記録, cid) をここに覚え、次のターンはそれを使って読みを省く。
 *
 * 守ること (やり直し不可・二重報酬なし):
 * - 書くのは今までどおり応答の前に CAS (swapRecord = 覚えた cid)。覚えたものが古ければ
 *   (別の isolate がターンを進めた・新しい遭遇・そらのはね) CAS が落ちて 409。そのとき覚えたものは捨てる。
 *   覚えた (battleId, turn) と同じターンが PDS で cid だけちがうことはない (書くたびに turn か battleId が変わる)
 *   ので、409 になるのは本当にそのターンがもう使われたときだけ。
 * - 覚えるのは、この isolate が PDS に書けた記録だけ。遊ぶ人から来た値は入らない。
 * - 決着のターンは、覚えたもので解いたなら消す前に PDS を読み直して cid を確かめる (battle-guard の settleGuard)。
 */
import type { BattleGuard } from './battle-guard';

interface Entry { guard: BattleGuard; cid: string }

/** DID ごとの、最後に書けた記録 (1 人 1 戦闘)。 */
const entries = new Map<string, Entry>();
/** 覚えたもので解いたターンの cid (DID ごと)。決着の前に読み直すかどうかに使う。 */
const served = new Map<string, string>();

/** 覚えておく人数の上限 (古いものから捨てる)。 */
const MAX_ENTRIES = 1000;

export function rememberGuard(guard: BattleGuard, cid: string): void {
  entries.delete(guard.did);
  entries.set(guard.did, { guard, cid });
  if (entries.size > MAX_ENTRIES) { const oldest = entries.keys().next().value!; entries.delete(oldest); served.delete(oldest); }
}

export function forgetGuard(did: string): void {
  entries.delete(did);
  served.delete(did);
}

/** その戦闘のそのターンを覚えていれば返す (読みを省く)。 */
export function cachedGuardFor<S, St>(did: string, battleId: string, turn: number): { guard: BattleGuard<S, St>; cid: string } | null {
  const e = entries.get(did);
  if (!e || e.guard.battleId !== battleId || e.guard.turn !== turn) return null;
  served.set(did, e.cid);
  // 呼び出し側が中身を書き換えても覚えたものが変わらないよう、写しを返す。
  return { guard: structuredClone(e.guard) as BattleGuard<S, St>, cid: e.cid };
}

/** その cid の記録を、PDS を読まずに使ったか。 */
export function servedFromCache(did: string, cid: string): boolean {
  return served.get(did) === cid;
}

/** テスト用: 覚えたものを全部捨てる (別の isolate のふり)。 */
export function resetGuardCache(): void {
  entries.clear();
  served.clear();
}
