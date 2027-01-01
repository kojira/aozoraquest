/**
 * オンボード用リセット (docs/19)。あおぞらワールドを「はじめから」体験するための完全ワイプ。
 *
 * 権威 gameState (所持品・装備・位置・レベル) はサーバーが持つのでサーバー経由で消し、
 * client 所有の PDS レコード (制作/戦闘/装備/世界/パワー/分析XP) は本人トークンで消す。
 * **投稿で貯めたパワー残高は保持**し、world 由来の消費/獲得 (battles/craft/sale/search) を
 * 0 に戻したうえで歓迎の +20 パワーを載せる。次のワールド入場で初期状態
 * (spawn + やくそう&そらのはね + Lv1 + 投稿由来パワー +20) から再開する。
 *
 * **順序の要点**: gameState 削除 (serverReset) を**最後**に行う。migrateInitState は次入場で
 * analysis(XP)/world(位置)/power(残高) を読んで初期状態を作るので、それらを先に掃除してから
 * gameState を消す。こうすると途中失敗しても「gameState は残る=旧状態のまま」で止まり、
 * 半端に古い Lv/位置で復帰しない。各ステップは冪等 (削除は no-op 安全、power は絶対値書き込み)
 * なので、失敗時は同じ操作を再実行すれば収束する (呼び出し側 UI = WorldResetAdmin (設定画面) が
 * エラーを拾ってリトライ導線にする)。
 *
 * dev + 管理者のみが UI から呼べる。自分の repo と自分の gameState しか触らない。
 */
import type { Agent } from '@atproto/api';
import { getRecord, putRecord } from './atproto';
import { COL } from './collections';
import { clearCraftLogQueue } from './craft-log-queue';
import { resetWorldPower } from './points';
import { serverReset, serverState } from './world-server';
import { refreshJobXp } from './use-job-xp';
import { refreshSelfDiagnosis } from './use-self-diagnosis';

/** 歓迎付与するあおぞらパワー (演出とともに加算)。 */
export const WELCOME_POWER = 20;

/** 通常オンボードのイントロ (会話データの冒頭の場面。D-DIALOGUE-006) を「見終えた」フラグの localStorage キー。
 *  これが '1' だとイントロは再生されない。リセット時に消すと新規と同じ導入から始まる。 */
export const ONBOARDING_DONE_KEY = 'aq-world-onboarding-done';
/** リセットで +20 を付与した直後だけ、再入場後の Blueskyちゃんの手渡しの最後に祝福演出を出すためのマーク
 *  (sessionStorage はリロードをまたいで残り、タブを閉じれば消える。使い捨て)。 */
export const WELCOME_BLESSING_PENDING_KEY = 'aq-welcome-blessing-pending';

/**
 * リセット完了後、**通常の新規オンボードルートを丸ごと再生**させる準備。
 * - イントロ overlay を再表示するため onboarding-done を消す (これが無いと「いきなり地図」になる)。
 * - 祝福 (+20) 演出を再入場後に出すためのマークを立てる (実際に +20 を付与したときだけ呼ぶ)。
 *
 * **契約**: 2 つのフラグの**再セット/消費・掃除の責任者はいずれも world 入場時**。ここは「立てる」だけ。
 * - 祝福マーク (sessionStorage): world 入場で grantStarter 分岐なら読み捨て、else 分岐でも削除 (必ず掃除)。
 * - onboarding-done (localStorage): world 入場でイントロを見終えたときに再び `'1'` に戻る。
 * この非対称のため、リセット後に**ワールドへ入らず離れる**と onboarding-done が消えたまま残り、
 * 次回どこかで /world を開くとイントロが 1 回だけ再生される (閉じれば `'1'` に戻り自己回復)。祝福マークも
 * 同じ窓に属するが sessionStorage なのでタブを閉じれば自然消滅する。対象は dev+管理者限定なので許容。
 *
 * **呼び出し側は遷移しない** (リセットするだけ)。フラグを storage に立てるだけで、
 * 管理者が自分で通常どおり精霊ブルスコン→「冒険する」→ワールドと進めば、world.tsx が入場時に
 * storage/サーバーから状態を読み直し、イントロ→手渡し→祝福を新規と同じ順で再生する。フラグは
 * localStorage/sessionStorage なのでその後の SPA 遷移をまたいで保持される。
 */
export function armOnboardingReplay(): void {
  try { localStorage.removeItem(ONBOARDING_DONE_KEY); } catch { /* private mode 等は諦める */ }
  try { sessionStorage.setItem(WELCOME_BLESSING_PENDING_KEY, '1'); } catch { /* private mode 等は諦める */ }
}

/** あるコレクションの全レコードを削除。**並列バッチの deleteRecord** で消す —
 *  1 件ずつ逐次 await するとレコードが多いアカウントで数十〜数百往復かかり実質ハングする
 *  (リセットが固まる不具合)。records を集めてから 25 件ずつ並列に削除する。
 *  applyWrites の一括削除はバッチ全体が落ちる/入力検証で同期 throw する事故があり、
 *  独立した deleteRecord を並列に投げる方が堅牢 (存在しない rkey は個別に無視)。
 *  未作成コレクションは何もしない。安全上限 10000 件 (暴走防止)。
 *  @internal export はテスト用 (並列削除の回帰防止)。 */
export async function deleteAllRecords(agent: Agent, did: string, collection: string): Promise<void> {
  const rkeys: string[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 100; page++) {
    let res;
    try {
      res = await agent.com.atproto.repo.listRecords({ repo: did, collection, limit: 100, ...(cursor ? { cursor } : {}) });
    } catch {
      return; // 未作成
    }
    for (const r of res.data.records) {
      const rkey = r.uri.split('/').pop();
      if (rkey) rkeys.push(rkey);
    }
    const next = res.data.cursor;
    if (!next || next === cursor || res.data.records.length === 0) break;
    cursor = next;
  }
  const BATCH = 25;
  for (let i = 0; i < rkeys.length; i += BATCH) {
    await Promise.all(
      rkeys.slice(i, i + BATCH).map((rkey) =>
        agent.com.atproto.repo.deleteRecord({ repo: did, collection, rkey }).catch(() => {}),
      ),
    );
  }
}

/** rkey='self' の 1 レコードを削除 (無ければ無視)。 */
async function deleteSelf(agent: Agent, did: string, collection: string): Promise<void> {
  await agent.com.atproto.repo.deleteRecord({ repo: did, collection, rkey: 'self' }).catch(() => {});
}

/** 分析レコードの XP を 0 に (= Lv1)。archetype / cognitiveScores / rpgStats 等は保持。 */
async function zeroAnalysisXp(agent: Agent, did: string): Promise<void> {
  const a = await getRecord<Record<string, unknown>>(agent, did, COL.analysis, 'self').catch(() => null);
  if (!a) return;
  const next: Record<string, unknown> = { ...a };
  const pl = a.playerLevel;
  if (pl && typeof pl === 'object') next.playerLevel = { ...(pl as object), xp: 0, streakDays: 0 };
  const jl = a.jobLevel;
  if (jl && typeof jl === 'object') next.jobLevel = { ...(jl as object), xp: 0 };
  await putRecord(agent, COL.analysis, 'self', next);
}

/**
 * 完全ワイプ → 初期状態へ。
 * 1. 所有物 (COL.craft = 制作/合成/売却)・戦闘履歴 (COL.battle) を全削除。
 *    battle も消すのは、power の battles 消費を 0 に戻す (resetWorldPower) のと整合させ、
 *    将来 power キャッシュが再集計されても battles が復活しないようにするため。
 * 2. 装備中 (COL.gear)・旧世界記録 (COL.world) を削除。
 * 3. 分析 XP を 0 に (Lv1)。
 * 4. power を絶対値で書き直す: world 消費/獲得を 0、歓迎 +20 を salePowerEarned に (冪等)。
 * 5. サーバー権威 gameState + 戦闘ガードを削除 → 次のワールド入場で初期状態を生成 (最後に実行)。
 * 6. 消したサーバー状態を写したクライアントキャッシュ (jobXp / analysis) を捨てて読み直す (#696)。
 *    残すと HUD が旧 Lv の最大 HP/MP を出し、サーバーの Lv で始まる戦闘と食い違う。
 *    refresh は購読中の画面にも伝わり、失敗は内部で握る (リセット自体は成功している)。
 */
export async function resetOnboarding(agent: Agent, did: string): Promise<void> {
  // 各ステップを label 付きで実行 — どのステップで失敗したかをエラーに載せて UI で分かるようにする
  // (「リセットに失敗」だけだと原因が特定できない不具合対応)。
  const step = async (label: string, fn: () => Promise<unknown>): Promise<void> => {
    try {
      await fn();
    } catch (e) {
      throw new Error(`${label}: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  // 節目に移っている間、サーバーはリセットを断る (D-BOOKMARK-001)。サーバーを消すのは最後なので、
  // 先に確かめないと、本人の記録だけ消えて止まる。読めないときも、何も消さずに止める。
  await step('bookmark', async () => {
    if ((await serverState(agent)).state.bookmark) throw new Error('節目に移っています。先に「元のデータに戻す」を押してください');
  });
  // 書けなかった記帳の保留も捨てる。残すと、消した制作レコードが次の入場で
  // 書き戻されて幽霊個体が並び、0 に戻したパワー消費も再集計で復活する。
  clearCraftLogQueue(did);
  await step('craft', () => deleteAllRecords(agent, did, COL.craft));
  await step('battle', () => deleteAllRecords(agent, did, COL.battle));
  await step('gear', () => deleteSelf(agent, did, COL.gear));
  await step('world', () => deleteSelf(agent, did, COL.world));
  await step('analysisXp', () => zeroAnalysisXp(agent, did));
  await step('power', () => resetWorldPower(agent, did, WELCOME_POWER));
  await step('serverReset', () => serverReset(agent));
  await Promise.all([refreshJobXp(agent, did), refreshSelfDiagnosis(agent, did)]);
}
