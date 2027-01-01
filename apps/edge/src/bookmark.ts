/**
 * **節目** (D-BOOKMARK-001)。dev で本人の進み具合を節目に置きかえ、あとで元に戻す。
 *
 * - 置きかえる前の gameState をそのまま `bookmarkBackup` に控え、読み直して確かめてから置きかえる。
 * - 置きかえた gameState には印 (`bookmark`) を付ける。**印がある間は控えを上書きしない** (控えは必ず印の無い状態から作る)。
 * - 印が無いのに残っている控えは、途中で止まった跡か、いま適用している途中のもの。戻すでは触らない (消すと、
 *   すぐ後に印が付いたとき元のデータを失う)。次の適用で取り直すので、残っていても害は無い。
 * - 控えは gameState より**先に**読む。逆順だと、別のリクエストが作ったばかりの控えを、古い状態で上書きできてしまう。
 *
 * 位置の署名は古いものも 10 分有効なまま (#368)。控えには触れられないが、署名の場所で動くことはできる。
 */
import { bookmarkProgress, type BookmarkDef, type HeroClass } from '@aozoraquest/core';
import { clearBattle } from './encounter-guard-write';
import { ResolverError, type ResolverEnv } from './battle-resolver';
import { casRecordLoop } from './cas-record';
import { emptyState, GAME_STATE_VERSION, gameStateCollection, normalizeState, readModifyWriteInPlace, rkeyForDid, XP_EPOCH, type GameState, type GameStateEnv } from './game-state';
import { readServerRepo } from './oauth-store';
import { getRecord, PdsError } from './pds';
import { decodeRecordNumbers } from './record-numbers';
import { adminNsidRoot } from './world-authoring';
import { serverDeleteRecord, serverPutRecord, ServerWriteError } from './server-pds';

export const bookmarkBackupCollection = (env: GameStateEnv): string => `${adminNsidRoot(env)}.bookmarkBackup`;

interface BackupRecord {
  /** PDS は無ければ足して保存する。読み直しの比較が合うよう、はじめから書く。 */
  $type: string;
  did: string;
  /** 控えた gameState の CID。印の `backup` と合うときだけ、その印の控えとして使う。 */
  source: string;
  savedAt: string;
  /** 書くたびに変える。片付けの CAS が、取り直した控えを古い控えと取り違えないため。 */
  nonce: string;
  /** PDS にあった gameState そのまま (小数は ~n: の文字列のまま)。 */
  state: GameState;
}
type Init = (did: string, nowIso: string) => Promise<GameState>;
export interface BookmarkStatus { active: { id: string; at: string } | null; hasBackup: boolean }

const same = (a: unknown, b: unknown): boolean => canonical(a) === canonical(b);
/** キーの順に左右されない比較用の文字列 (PDS は並べかえて返す)。 */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`).join(',')}}`;
  return JSON.stringify(v) ?? 'null';
}

async function readRaw<T>(env: GameStateEnv, did: string, collection: string): Promise<{ value: T; cid: string } | null> {
  const repo = env.OAUTH_TOKENS ? await readServerRepo(env.OAUTH_TOKENS) : null;
  if (!repo) throw new ServerWriteError('サーバートークン未 bootstrap', 'not-bootstrapped');
  const rec = await getRecord<T>(repo.pdsUrl, repo.did, collection, rkeyForDid(did));
  if (!rec) return null;
  if (!rec.cid) throw new PdsError('CID の無いレコード', 502);
  return { value: rec.value, cid: rec.cid };
}

/** 控え → gameState の順に読む (ファイル冒頭の理由)。 */
async function readBoth(env: GameStateEnv, did: string) {
  const backup = await readRaw<BackupRecord>(env, did, bookmarkBackupCollection(env));
  const state = await readRaw<GameState>(env, did, gameStateCollection(env));
  return { backup, state };
}

/** 印に対応する控え。無い・読めない・別のものなら止める (元のデータを失わないため)。 */
function backupOf(did: string, mark: NonNullable<GameState['bookmark']>, backup: { value: BackupRecord } | null): BackupRecord {
  const b = backup?.value;
  if (!b || b.did !== did || b.source !== mark.backup || !b.state || typeof b.state !== 'object' || b.state.did !== did || b.state.bookmark) {
    throw new ResolverError('元のデータの控えが見つからないか、読めません。何も変えずに止めました', 409, 'bookmark_backup_missing');
  }
  return b;
}

async function saveBackup(env: GameStateEnv, did: string, now: number, source: { value: GameState; cid: string }, old: string | null): Promise<BackupRecord> {
  const record: BackupRecord = { $type: bookmarkBackupCollection(env), did, source: source.cid, savedAt: new Date(now * 1000).toISOString(), nonce: crypto.randomUUID(), state: source.value };
  await serverPutRecord(env, now, bookmarkBackupCollection(env), rkeyForDid(did), record, old);
  const saved = await readRaw<BackupRecord>(env, did, bookmarkBackupCollection(env));
  if (!saved || !same(saved.value, record)) throw new ResolverError('元のデータを控えられなかったので、止めました', 409, 'bookmark_backup_failed');
  return record;
}

const stampState = (did: string, now: number) => (next: GameState): GameState => {
  const iso = new Date(now * 1000).toISOString();
  return { ...next, did, version: GAME_STATE_VERSION, updatedAt: iso, positionAt: iso };
};

function milestoneState(cur: GameState, def: BookmarkDef, hero: HeroClass, mark: NonNullable<GameState['bookmark']>): GameState {
  return {
    ...emptyState(cur.did, ''),
    // 投稿の XP とログインのごほうびは受け取り済みのまま (適用した直後に Lv が動かないように)。
    playerXp: cur.playerXp,
    ...(cur.xpClaims ? { xpClaims: cur.xpClaims } : {}),
    ...(cur.claimDay ? { claimDay: cur.claimDay } : {}),
    ...(cur.streakDays !== undefined ? { streakDays: cur.streakDays } : {}),
    ...(cur.lastPostAt !== undefined ? { lastPostAt: cur.lastPostAt } : {}),
    ...bookmarkProgress(def, hero),
    xpEpoch: XP_EPOCH,
    bookmark: mark,
  };
}

/** 適用してよいか確かめて、今の状態を返す。だめなら何も変えずに止める。 */
function applicable(did: string, { backup, state }: Awaited<ReturnType<typeof readBoth>>): { cur: GameState; state: { value: GameState; cid: string }; kept: BackupRecord | null } {
  if (!state) throw new ResolverError('進み具合が見つかりません', 409, 'bookmark_no_state');
  const cur = normalizeState(decodeRecordNumbers(state.value));
  if (cur.listings?.length || cur.marketHolds?.length) throw new ResolverError('街に出品中か、買いものの途中です。終わらせてから使ってください', 409, 'bookmark_market_busy');
  return { cur, state, kept: cur.bookmark ? backupOf(did, cur.bookmark, backup) : null };
}

/** 控えの競合 (別のリクエストが先に書いた) は 409 にして、押し直してもらう。 */
async function conflictAs409<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch (e) {
    if (e instanceof PdsError && (e.xrpcError === 'InvalidSwap' || e.xrpcError === 'CasExhausted')) throw new ResolverError('ほかの操作と重なりました。もう一度押してください', 409, 'bookmark_conflict');
    throw e;
  }
}

export async function applyBookmark(env: ResolverEnv, did: string, def: BookmarkDef, hero: HeroClass, now: number, init: Init): Promise<BookmarkStatus> {
  return conflictAs409(async () => {
    // まだ一度も保存していない人は、はじめの状態を先に作る (戻す先が要る)。
    if (!(await readRaw<GameState>(env, did, gameStateCollection(env)))) await readModifyWriteInPlace(env, did, (cur) => cur, { now, init });
    applicable(did, await readBoth(env, did)); // 断るなら、進行中の戦いを消す前に
    await clearBattle(env, did, now);
    let mark: NonNullable<GameState['bookmark']> | null = null;
    const written = await casRecordLoop<GameState>(env, {
      collection: gameStateCollection(env), rkey: rkeyForDid(did), now, retries: 5, writeWhenCreated: false,
      read: async () => {
        const both = await readBoth(env, did);
        const { cur, state, kept } = applicable(did, both);
        const saved = kept ?? await saveBackup(env, did, now, state, both.backup?.cid ?? null);
        mark = { id: def.id, at: new Date(now * 1000).toISOString(), backup: saved.source, nonce: crypto.randomUUID() };
        return { value: cur, cid: state.cid };
      },
      fresh: async () => { throw new ResolverError('進み具合が見つかりません', 409, 'bookmark_no_state'); },
      mutate: (cur) => milestoneState(cur, def, hero, mark!),
      stamp: stampState(did, now),
    });
    await clearBattle(env, did, now);
    return { active: { id: written.bookmark!.id, at: written.bookmark!.at }, hasBackup: true };
  });
}

export async function restoreBookmark(env: ResolverEnv, did: string, now: number): Promise<BookmarkStatus & { restored: boolean }> {
  return conflictAs409(async () => {
    let backupCid: string | null = null;
    let original: GameState | null = null;
    await casRecordLoop<GameState>(env, {
      collection: gameStateCollection(env), rkey: rkeyForDid(did), now, retries: 5, writeWhenCreated: false,
      read: async () => {
        const { backup, state } = await readBoth(env, did);
        backupCid = backup?.cid ?? null;
        original = state?.value.bookmark ? decodeRecordNumbers(backupOf(did, state.value.bookmark, backup).state) : null;
        return state;
      },
      fresh: async () => emptyState(did, ''),
      mutate: (cur) => original ?? cur, // 印が無ければ何も書かない
      stamp: stampState(did, now),
    });
    if (original === null) return { active: null, hasBackup: backupCid !== null, restored: false };
    await clearBattle(env, did, now);
    // 戻ったことを読み直して確かめてから、控えを消す。
    const after = await readRaw<GameState>(env, did, gameStateCollection(env));
    if (!after || after.value.bookmark) throw new ResolverError('元に戻せたか確かめられませんでした。控えは残してあります', 409, 'bookmark_restore_unconfirmed');
    if (backupCid) await serverDeleteRecord(env, now, bookmarkBackupCollection(env), rkeyForDid(did), backupCid, { goneOk: true });
    return { active: null, hasBackup: false, restored: true };
  });
}

export async function bookmarkStatus(env: GameStateEnv, did: string): Promise<BookmarkStatus> {
  const { backup, state } = await readBoth(env, did);
  const mark = state?.value.bookmark;
  return { active: mark ? { id: mark.id, at: mark.at } : null, hasBackup: backup !== null };
}
