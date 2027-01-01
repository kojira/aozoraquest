/**
 * 節目 (D-BOOKMARK-001、dev だけ)。進み具合の控えと置きかえはサーバーがする。
 * ここでは、本人の PDS にある地図のメモ (world/self) と装備の記録 (gear/self) を一緒に控えて、置きかえて、戻す。
 *
 * 控えは 1 つのレコードで、節目に移っている間は書きかえない。戻す順は 本人の記録 → サーバー → 控えを消す。
 * サーバーを先に戻して途中で止まると、印が消えて、次の適用が節目の記録を「元のデータ」として控えてしまう。
 */
import type { Agent } from '@atproto/api';
import { allNpcs, GEAR_SLOTS, gameQuestById, LXM, npcTown } from '@aozoraquest/core';
import { getRecord, getRecordWithCid, putRecord } from './atproto';
import { COL } from './collections';
import type { GearRefs } from './gear';
import { callEdge, serverState, type ServerGameState } from './world-server';
import { loadAuthoredWorld } from './world-authoring';
import { recordTownArrival } from './world-state';
import { announceBookmarkChange } from './bookmark-tabs';

export interface BookmarkSummary { id: string; name: string; description: string; level: number; gearGrade: number }
export interface BookmarkStatus { active: { id: string; at: string } | null; hasBackup: boolean }
interface LocalCopy { world: Record<string, unknown> | null; gear: Record<string, unknown> | null; savedAt: string }

const COPY_RKEY = 'bookmark-backup';
/** 控えを書いて読み直すぶん、ふだんの操作より長く待つ。 */
const TIMEOUT_MS = 30_000;
const call = <T>(agent: Agent, lxm: string, op: string, body: unknown = {}) => callEdge<T>(agent, lxm, `/api/bookmark/${op}`, body, TIMEOUT_MS);

export const listBookmarks = async (agent: Agent): Promise<BookmarkSummary[]> => (await call<{ bookmarks: BookmarkSummary[] }>(agent, LXM.bookmarkList, 'list')).bookmarks;
export const bookmarkStatus = (agent: Agent) => call<BookmarkStatus>(agent, LXM.bookmarkStatus, 'status');

const readCopy = (agent: Agent, did: string) => getRecordWithCid<LocalCopy>(agent, did, COL.world, COPY_RKEY);
const OVERLAPPED = 'ほかのタブの操作と重なりました。もう一度押してください';

/** 本人の記録を控えて、控えの CID を返す。もう節目にいるなら、ある控えをそのまま使う。 */
async function keepLocal(agent: Agent, did: string): Promise<string> {
  const before = await bookmarkStatus(agent);
  const [world, gear] = await Promise.all([
    getRecord<Record<string, unknown>>(agent, did, COL.world, 'self'),
    getRecord<Record<string, unknown>>(agent, did, COL.gear, 'self'),
  ]);
  // 読んでいる間にほかのタブが移った・戻したなら、読んだものが元の記録とは限らない。
  const after = await bookmarkStatus(agent);
  if (before.active?.at !== after.active?.at) throw new Error(OVERLAPPED);
  if (after.active) {
    const kept = await readCopy(agent, did);
    if (!kept?.cid) throw new Error('地図のメモと装備の控えが見つかりません。先に「元のデータに戻す」を押してください');
    return kept.cid;
  }
  const savedAt = new Date().toISOString();
  await putRecord(agent, COL.world, COPY_RKEY, { world, gear, savedAt });
  const saved = await readCopy(agent, did);
  if (!saved?.cid || saved.value.savedAt !== savedAt) throw new Error('地図のメモと装備を控えられなかったので、止めました');
  return saved.cid;
}

/** 節目の地図のメモ: 済んだ依頼の町と最後の町を、訪れたことにする。 */
export function bookmarkWorldRecord(state: Pick<ServerGameState, 'x' | 'y' | 'lastTown' | 'questsDone'>): Record<string, unknown> {
  const towns = (state.questsDone ?? []).flatMap((id) => {
    const npc = allNpcs().find((n) => n.id === gameQuestById(id)?.npcId);
    const town = npc && npcTown(npc);
    return town ? [{ x: town.x, y: town.y }] : [];
  });
  const last = state.lastTown ?? { x: state.x, y: state.y };
  let memo = { lastTown: null as { x: number; y: number } | null, regions: [] as number[], visitedTowns: [] as { x: number; y: number }[] };
  for (const town of [...towns, last]) memo = recordTownArrival(memo, town).state;
  // 今いる場所はサーバーが持つ。ここには町を書く (建物の中の座標は、外の座標として読まれてしまう)。
  return { x: last.x, y: last.y, lastTownX: last.x, lastTownY: last.y, regions: memo.regions, visitedTowns: memo.visitedTowns, gotStarterFeather: true, updatedAt: new Date().toISOString() };
}

/** 節目で主人公に持たせた装備 (core の bookmarkProgress の rkey)。 */
export function bookmarkGearRefs(id: string, pieces: ServerGameState['pieces']): GearRefs {
  return Object.fromEntries(GEAR_SLOTS.flatMap((slot) => {
    const rkey = `bm-${id}-hero-${slot}`;
    return pieces?.some((p) => p.rkey === rkey) ? [[slot, rkey]] : [];
  }));
}

export async function applyBookmark(agent: Agent, did: string, id: string): Promise<void> {
  announceBookmarkChange();
  await loadAuthoredWorld(); // 読めないなら、何か変える前に止まる
  const copyCid = await keepLocal(agent, did);
  await call(agent, LXM.bookmarkApply, 'apply', { id });
  const { state } = await serverState(agent);
  // 上書きする直前に、控えが自分の確かめたもののままか見る (ほかのタブが戻した・取り直したなら触らない)。
  const overwrite = async (collection: string, record: object) => {
    if ((await readCopy(agent, did))?.cid !== copyCid) throw new Error(OVERLAPPED);
    await putRecord(agent, collection, 'self', record);
  };
  await overwrite(COL.world, bookmarkWorldRecord(state));
  await overwrite(COL.gear, { ...bookmarkGearRefs(id, state.pieces), updatedAt: new Date().toISOString() });
  announceBookmarkChange();
}

const putBack = (agent: Agent, did: string, collection: string, value: Record<string, unknown> | null) =>
  value ? putRecord(agent, collection, 'self', value) : agent.com.atproto.repo.deleteRecord({ repo: did, collection, rkey: 'self' });

/** 元に戻す。本人の記録の控えが無ければ、サーバーだけ戻して localRestored: false を返す。 */
export async function restoreBookmark(agent: Agent, did: string): Promise<{ localRestored: boolean }> {
  announceBookmarkChange();
  const { active, hasBackup } = await bookmarkStatus(agent);
  // サーバーの控えが無ければサーバーが断る。本人の記録だけ先に戻さない。
  const copy = active && hasBackup ? await readCopy(agent, did) : null;
  if (copy) {
    await putBack(agent, did, COL.world, copy.value.world);
    await putBack(agent, did, COL.gear, copy.value.gear);
  }
  await call(agent, LXM.bookmarkRestore, 'restore');
  // 読んだときのままの控えだけを消す (ほかのタブが取り直した控えは残す)。残っても次に移るときに取り直すので、失敗にしない。
  if (copy?.cid) await agent.com.atproto.repo.deleteRecord({ repo: did, collection: COL.world, rkey: COPY_RKEY, swapRecord: copy.cid }).catch((e: unknown) => console.warn('[bookmark] copy cleanup failed', e));
  announceBookmarkChange();
  return { localRestored: !active || copy !== null };
}
