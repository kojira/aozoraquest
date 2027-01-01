/** 節目の適用・控え・戻す (D-BOOKMARK-001)。データはすべて作り物。 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BOND_TUNING, LXM, MAX_FLAGS, worldOverlay, type BookmarkDef, type StoryBattleDef } from '@aozoraquest/core';
import { applyBookmark, bookmarkStatus, restoreBookmark } from '../src/bookmark';
import { handleReset, handleTurn, sealEncounter } from '../src/battle-resolver';
import { readGuard } from '../src/battle-guard';
import { resetGuardCache } from '../src/battle-guard-cache';
import { normalizeState, readModifyWrite, readModifyWriteInPlace, readState, rkeyForDid, type GameState } from '../src/game-state';
import { marketBuy } from '../src/market-buy';
import { marketList } from '../src/market';
import { handlePartyMode } from '../src/party-orders-route';
import { handleRequest, type Env } from '../src/router';
import { encodeRecordNumbers } from '../src/record-numbers';
import { resetAuthoredWorldCache } from '../src/world-authoring';
import { TEST_MONSTERS } from '../../../packages/core/src/__tests__/helpers/monster-fixture';
import { DID, GS, listingIn, makeEnv, NOW, piece, seedGs, serverPds, serviceJwt, TOWN } from './support/market-env';

const GS_COL = 'app.aozoraquest.dev.gameState';
const BACKUP = 'app.aozoraquest.dev.bookmarkBackup';
const KEY = `${BACKUP}/${rkeyForDid(DID)}`;
const town = worldOverlay().towns[0]!;
const bm = (over: Partial<BookmarkDef> = {}): BookmarkDef => ({
  id: 'test-a', name: 'テスト', description: 'ためし', level: 11, gearGrade: 2, allies: [], flags: ['test_a'], questsDone: [], activeQuests: [],
  keyItems: {}, openedSpots: ['spot-a'], position: { x: town.x, y: town.y }, lastTown: { x: town.x, y: town.y }, adventurerRank: 1, bond: 0, battleWins: 4, power: 200, items: { herb: 3 }, ...over,
});
/** PDS にある元の状態 ($type が付き、小数は ~n: の文字列)。知らない欄・パーティも含む。 */
const ORIGINAL = encodeRecordNumbers(GS({ power: 77, jobXp: { warrior: 12.5 }, materials: { herb: 1, 'kotodama-pen': 1 }, flags: ['own'], carryHp: 5, party: { ids: [] }, ...({ unknownField: { a: 1 }, $type: GS_COL } as object) }));
const withoutStamp = ({ updatedAt: _u, positionAt: _p, version: _v, ...rest }: GameState) => rest;
const init = async () => GS();

describe('節目 (D-BOOKMARK-001)', () => {
  const orig = globalThis.fetch;
  let env: Awaited<ReturnType<typeof makeEnv>>;
  let pds: ReturnType<typeof serverPds>;
  const use = (state: GameState | null, extra: Record<string, unknown> = {}) => {
    pds = serverPds({ ...(state ? seedGs(state) : {}), ...extra });
    globalThis.fetch = pds.fn;
  };
  const apply = (def = bm(), now = NOW) => applyBookmark(env, DID, def, 'warrior', now, init);
  const current = async () => (await readState(env, DID))!.state;
  beforeEach(async () => { env = await makeEnv(); resetGuardCache(); use(ORIGINAL); });
  afterEach(() => { globalThis.fetch = orig; });

  it('適用して戻すと、小数や知らない欄も含めて元と同じになり、控えは消える', async () => {
    const before = await current();
    expect(await apply()).toMatchObject({ active: { id: 'test-a' }, hasBackup: true });
    expect(await current()).toMatchObject({ flags: ['test_a'], power: 200, bookmark: { id: 'test-a' } });
    expect((await current()).party).toBeUndefined();
    expect(await restoreBookmark(env, DID, NOW + 5)).toMatchObject({ active: null, hasBackup: false, restored: true });
    expect(withoutStamp(await current())).toEqual(withoutStamp(before));
    expect(pds.store.has(KEY)).toBe(false);
  });

  it('PDS が足す $type と ~n: の小数が、控えを通っても戻した後もそのまま残る (PDS は小数を拒むので、控えにも生の小数を書かない)', async () => {
    const raw = structuredClone(pds.gs());
    expect(raw.jobXp.warrior).toBe('~n:12.5');
    await apply();
    const kept = pds.store.get(KEY)!.value as { $type: string; state: GameState };
    expect(kept.$type).toBe(BACKUP);
    expect(kept.state).toEqual(raw);
    await restoreBookmark(env, DID, NOW + 1);
    expect(withoutStamp(pds.gs())).toEqual(withoutStamp(raw));
    expect((await current()).jobXp.warrior).toBe(12.5);
  });

  it('2 つ目の節目に移っても控えは書きかえず、最初の元データに戻る', async () => {
    await apply();
    const first = structuredClone(pds.store.get(KEY));
    await readModifyWrite(env, DID, (c) => ({ ...c, power: 1 }), { now: NOW + 1 });
    await apply(bm({ id: 'test-b' }), NOW + 2);
    expect(pds.store.get(KEY)).toEqual(first);
    await restoreBookmark(env, DID, NOW + 3);
    expect((await current()).power).toBe(77);
  });

  it('控えを書けない・読み直すと違うときは適用しない', async () => {
    pds.setFailPut((c) => c === BACKUP);
    await expect(apply()).rejects.toThrow();
    expect(pds.gs()).toEqual(ORIGINAL);
    pds.setFailPut(() => false);
    const real = pds.fn;
    globalThis.fetch = (async (u: string, i?: RequestInit) => {
      const res = await real(u, i);
      if (!String(u).includes('getRecord') || !String(u).includes('bookmarkBackup') || !res.ok) return res;
      const rec = (await res.json()) as { value: { state: GameState } };
      return new Response(JSON.stringify({ ...rec, value: { ...rec.value, state: { ...rec.value.state, power: 0 } } }), { status: 200 });
    }) as typeof fetch;
    await expect(apply()).rejects.toMatchObject({ code: 'bookmark_backup_failed' });
    expect(pds.gs()).toEqual(ORIGINAL);
  });

  it('控えた直後に止まっても、その後に遊んだぶんを控え直してから適用する', async () => {
    pds.setFailPut((c) => c === GS_COL);
    await expect(apply()).rejects.toThrow();
    pds.setFailPut(() => false);
    expect(pds.store.has(KEY)).toBe(true);
    await readModifyWrite(env, DID, (c) => ({ ...c, power: 90 }), { now: NOW + 1 });
    await apply(bm(), NOW + 2);
    await restoreBookmark(env, DID, NOW + 3);
    expect((await current()).power).toBe(90);
  });

  it('「移る」が控えてから印を付けるまでの間に「戻す」が読んでも、印を付けた後に控えは消えない', async () => {
    const real = pds.fn;
    let release = () => {};
    const released = new Promise<void>((r) => { release = r; });
    let restoring: Promise<unknown> | undefined;
    pds.setBeforePut(async (c) => {
      if (c !== GS_COL || restoring) return;
      // 「戻す」は新しい控えと、まだ印の無い state を読む。控えを消しに来たら、印が付くまで待たせる。
      await new Promise<void>((reached) => {
        globalThis.fetch = (async (u: string, i?: RequestInit) => {
          if (String(u).includes('deleteRecord') && String(i?.body).includes(BACKUP)) { reached(); await released; }
          return real(u, i);
        }) as typeof fetch;
        restoring = restoreBookmark(env, DID, NOW).finally(reached);
      });
    });
    await apply();
    release();
    expect(await restoring).toMatchObject({ restored: false });
    expect(await bookmarkStatus(env, DID)).toMatchObject({ active: { id: 'test-a' }, hasBackup: true });
    await restoreBookmark(env, DID, NOW + 1);
    expect((await current()).power).toBe(77);
  });

  it('戻した後に控えを消せなくても、節目にいるとは見せず、押し直してもその後に遊んだぶんを巻き戻さない。残った控えは次の適用で取り直す', async () => {
    await apply();
    pds.setFailDelete((c) => c === BACKUP);
    await expect(restoreBookmark(env, DID, NOW + 1)).rejects.toThrow();
    pds.setFailDelete(() => false);
    await readModifyWrite(env, DID, (c) => ({ ...c, power: 91 }), { now: NOW + 2 });
    expect(await restoreBookmark(env, DID, NOW + 3)).toMatchObject({ active: null, restored: false, hasBackup: true });
    expect(await bookmarkStatus(env, DID)).toEqual({ active: null, hasBackup: true });
    expect((await current()).power).toBe(91);
    await apply(bm(), NOW + 4);
    await restoreBookmark(env, DID, NOW + 5);
    expect((await current()).power).toBe(91);
  });

  it('適用の途中に別の書き込みが割り込んでも、置きかえられる直前の状態を控える', async () => {
    let once = true;
    pds.setBeforePut(async (c) => {
      if (c !== GS_COL || !once) return;
      once = false;
      pds.store.set(`${GS_COL}/${rkeyForDid(DID)}`, { value: { ...ORIGINAL, power: 99 }, cid: 'other' });
    });
    await apply();
    await restoreBookmark(env, DID, NOW + 1);
    expect((await current()).power).toBe(99);
  });

  it('印があるのに控えが無い・別のものなら、適用も戻すも何も変えずに止める', async () => {
    await apply();
    const kept = pds.store.get(KEY)!;
    for (const broken of [null, { ...(kept.value as object), source: 'other' }, { ...(kept.value as object), state: null }]) {
      if (broken) pds.store.set(KEY, { value: broken, cid: 'x' }); else pds.store.delete(KEY);
      const before = pds.gs();
      await expect(apply(bm({ id: 'test-b' }))).rejects.toMatchObject({ code: 'bookmark_backup_missing' });
      await expect(restoreBookmark(env, DID, NOW + 1)).rejects.toMatchObject({ code: 'bookmark_backup_missing' });
      expect(pds.gs()).toEqual(before);
    }
  });

  it('印は読みの変換とふつうの書き込みで消えず、戻すまで控えに触らない', async () => {
    await apply();
    const kept = structuredClone(pds.store.get(KEY));
    await readModifyWrite(env, DID, (c) => ({ ...c, x: c.x + 1 }), { now: NOW + 1 });
    await readModifyWriteInPlace(env, DID, (c) => ({ ...c, power: c.power - 1 }), { now: NOW + 2 });
    expect(normalizeState({ ...(await current()), xpEpoch: 0 }).bookmark).toMatchObject({ id: 'test-a' });
    expect(await bookmarkStatus(env, DID)).toMatchObject({ active: { id: 'test-a' }, hasBackup: true });
    expect(pds.store.get(KEY)).toEqual(kept);
  });

  it('まだ保存の無い人は、はじめの状態を作ってから控える', async () => {
    use(null);
    await apply();
    await restoreBookmark(env, DID, NOW + 1);
    expect((await current()).power).toBe(50);
  });

  it('上限を超えるフラグの節目は、切り捨てずにエラーにして何も変えない', async () => {
    await expect(apply(bm({ flags: Array.from({ length: MAX_FLAGS + 1 }, (_, i) => `f${i}`) }))).rejects.toThrow(/多すぎる/);
    expect(pds.gs()).toEqual(ORIGINAL);
  });

  it('出品中・買いものの途中なら断り、節目の間は売り買いできない', async () => {
    const hold = { op: 'o', listingId: 'l', seller: 'did:plc:bob', town: TOWN, itemId: 'wp-knife', level: 0, price: 1, at: NOW };
    for (const busy of [GS({ listings: [listingIn(TOWN, 'L1')] }), GS({ marketHolds: [hold] })]) {
      use(busy);
      await expect(apply()).rejects.toMatchObject({ status: 409, code: 'bookmark_market_busy' });
      expect(pds.store.has(KEY)).toBe(false);
    }
    use(ORIGINAL);
    await apply();
    await readModifyWriteInPlace(env, DID, (c) => ({ ...c, pieces: [...(c.pieces ?? []), piece(9)] }), { now: NOW });
    await expect(marketList(env, DID, { pieceRkey: 'p9', price: 5, rkey: 'X1' }, NOW)).rejects.toMatchObject({ status: 409, code: 'bookmark_active' });
    await expect(marketBuy(env, DID, { seller: 'did:plc:bob', listingId: 'L', rkey: 'X2' }, NOW)).rejects.toMatchObject({ status: 409, code: 'bookmark_active' });
  });

  it('前の戦いは、適用しても戻しても続きを決着できない (この isolate が覚えた記録も使わない)', async () => {
    for (const jump of [() => apply(), () => restoreBookmark(env, DID, NOW + 1)]) {
      const e = await sealEncounter(env, DID, await current(), TOWN.x, TOWN.y, 1, NOW, 'app.aozoraquest.dev');
      expect(await readGuard(env, DID)).not.toBeNull();
      await jump();
      const before = pds.gs();
      expect(await readGuard(env, DID)).toBeNull();
      await expect(handleTurn(env, DID, e.battleId, 0, 'attack', NOW + 2, 'app.aozoraquest.dev')).rejects.toMatchObject({ status: 409 });
      expect(pds.gs()).toEqual(before);
    }
  });

  describe('前の戦いの決着が、切りかえた後のデータに入らない', () => {
    const NS = 'app.aozoraquest.dev';
    const GUARD = `${NS}.battleGuard`;
    const story = { id: 'test-battle', monsterId: TEST_MONSTERS[0]!.id, count: 1, winFlag: 'test_won', loseFlag: 'test_lost' } as StoryBattleDef;
    const seal = async (battle?: StoryBattleDef) => sealEncounter(env, DID, await current(), TOWN.x, TOWN.y, 1, NOW, NS, undefined, undefined, battle);
    /** 決着するまで戦う。 */
    const fight = async (battleId: string) => {
      for (let turn = 0; turn < 200; turn++) {
        const r = await handleTurn(env, DID, battleId, turn, 'attack', NOW + 2, NS);
        if (r.outcome !== 'ongoing') return r;
      }
      throw new Error('決着しない');
    };
    /** 記録を消した直後 (報酬の CAS が読む前) に work を 1 回はさむ。 */
    const afterGuardDeleted = (work: () => Promise<unknown>) => {
      const real = pds.fn;
      let once = true;
      globalThis.fetch = (async (u: string, i?: RequestInit) => {
        const res = await real(u, i);
        if (once && String(u).includes('deleteRecord') && String(i?.body).includes(GUARD)) { once = false; await work(); }
        return res;
      }) as typeof fetch;
    };
    /** 報酬を書く直前 (CAS が読んだ後) に work を 1 回はさむ。 */
    const beforeReward = (work: () => Promise<unknown>) => {
      let once = true;
      pds.setBeforePut(async (c) => { if (once && c === GS_COL) { once = false; await work(); } });
    };

    it.each([['記録を消した後', afterGuardDeleted], ['報酬を書く直前', beforeReward]] as const)('%sに「戻す」が入ると 409 で、戻したデータは変わらない', async (_n, hook) => {
      for (const battle of [undefined, story]) {
        use(ORIGINAL);
        await apply();
        const e = await seal(battle);
        let restored: GameState | undefined;
        hook(async () => { await restoreBookmark(env, DID, NOW + 1); restored = structuredClone(pds.gs()); });
        await expect(fight(e.battleId)).rejects.toMatchObject({ status: 409, code: 'bookmark_changed' });
        expect(restored).toBeDefined();
        expect(pds.gs()).toEqual(restored);
      }
    });

    it('元のデータで始めた戦いの決着も、途中で節目に移ると節目のデータに入らない', async () => {
      const e = await seal();
      let moved: GameState | undefined;
      afterGuardDeleted(async () => { await apply(); moved = structuredClone(pds.gs()); });
      await expect(fight(e.battleId)).rejects.toMatchObject({ code: 'bookmark_changed' });
      expect(pds.gs()).toEqual(moved);
    });

    it('別の isolate が切りかえの後に前の遭遇の記録を書いても、決着で止まる。同じ節目に同じ秒に移り直しても別のものと見る', async () => {
      for (const jump of [() => restoreBookmark(env, DID, NOW), () => apply()]) {
        use(ORIGINAL);
        await apply();
        const e = await seal();
        const late = structuredClone(pds.store.get(`${GUARD}/${rkeyForDid(DID)}`)!);
        await jump();
        pds.store.set(`${GUARD}/${rkeyForDid(DID)}`, late);
        const before = structuredClone(pds.gs());
        await expect(fight(e.battleId)).rejects.toMatchObject({ code: 'bookmark_changed' });
        expect(pds.gs()).toEqual(before);
      }
    });

    it('切りかえが無ければ、節目の中でも外でも決着する。印の無い人の記録には何も足さない', async () => {
      const own = await seal();
      expect(JSON.stringify(pds.store.get(`${GUARD}/${rkeyForDid(DID)}`)!.value)).not.toContain('bookmark');
      await fight(own.battleId);
      await apply();
      await fight((await seal()).battleId);
      expect(pds.gs().bookmark).toMatchObject({ id: 'test-a' });
    });
  });

  it('適用を断るとき (出品中・控えが無い) は、進行中の戦いを消さない', async () => {
    const seal = async () => sealEncounter(env, DID, await current(), TOWN.x, TOWN.y, 1, NOW, 'app.aozoraquest.dev');
    use(GS({ listings: [listingIn(TOWN, 'L1')] }));
    const listed = await seal();
    await expect(apply()).rejects.toMatchObject({ code: 'bookmark_market_busy' });
    expect((await readGuard(env, DID))?.guard.battleId).toBe(listed.battleId);
    use(ORIGINAL);
    await apply();
    const marked = await seal();
    pds.store.delete(KEY);
    await expect(apply(bm({ id: 'test-b' }))).rejects.toMatchObject({ code: 'bookmark_backup_missing' });
    expect((await readGuard(env, DID))?.guard.battleId).toBe(marked.battleId);
  });

  it('きずなが上限の節目では、仲間に「めいれい」を選べる。0 なら選べない', async () => {
    const ally = { adventurerRank: 2, allies: [{ name: 'アル', archetype: 'warrior' as const, line: 'いこう。' }] };
    const command = async () => handlePartyMode(env, DID, (await current()).party!.ids[0], 'manual', NOW + 1, 'app.aozoraquest.dev');
    await apply(bm({ ...ally, bond: 0 }));
    await expect(command()).rejects.toMatchObject({ code: 'bond_too_low' });
    await apply(bm({ ...ally, bond: BOND_TUNING.max }));
    expect(Object.values((await command()).party.mode!)).toEqual(['manual']);
  });

  it('節目の間は「はじめから」を断り、戻した後はできる', async () => {
    await apply();
    await expect(handleReset(env, DID, NOW)).rejects.toMatchObject({ status: 409, code: 'bookmark_active' });
    expect(pds.gs().bookmark).toBeDefined();
    await restoreBookmark(env, DID, NOW + 1);
    expect(await handleReset(env, DID, NOW + 2)).toEqual({ ok: true });
  });
});

describe('節目の道', () => {
  const orig = globalThis.fetch;
  const real = Math.floor(Date.now() / 1000);
  const post = (op: 'list' | 'status' | 'apply' | 'restore', did = DID, body: unknown = {}) => {
    const lxm = { list: LXM.bookmarkList, status: LXM.bookmarkStatus, apply: LXM.bookmarkApply, restore: LXM.bookmarkRestore }[op];
    return new Request(`https://edge.test/api/bookmark/${op}`, { method: 'POST', headers: { authorization: `Bearer ${serviceJwt(did, lxm)}` }, body: JSON.stringify(body) });
  };
  let pds: ReturnType<typeof serverPds>;
  beforeEach(() => {
    resetAuthoredWorldCache();
    pds = serverPds({ ...seedGs(ORIGINAL), 'app.aozoraquest.dev.world.bookmarks/self': { bookmarks: [bm({ flags: ['secret_flag'] })] } });
    globalThis.fetch = pds.fn;
  });
  afterEach(() => { globalThis.fetch = orig; resetAuthoredWorldCache(); });
  const dev = async (over: Partial<Env> = {}): Promise<Env> => ({ ...(await makeEnv('dev', real + 7200)), ADMIN_DIDS: 'did:plc:admin', ...over });

  it('本番の設定では、管理者でも無い道と同じ 404', async () => {
    const env = { ...(await makeEnv(null, real + 7200)), ADMIN_DIDS: DID, BOOKMARK_DIDS: DID };
    for (const op of ['list', 'status', 'apply', 'restore'] as const) {
      const res = await handleRequest(post(op, DID, { id: 'test-a' }), env);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: 'not_found', path: `/api/bookmark/${op}` });
    }
    expect(pds.gs()).toEqual(ORIGINAL);
  });

  it('許可の無い人は 403、管理者と BOOKMARK_DIDS の人は使える。一覧にフラグなどの中身は出さない', async () => {
    for (const op of ['list', 'status', 'apply', 'restore'] as const) expect((await handleRequest(post(op), await dev())).status).toBe(403);
    expect((await handleRequest(post('status', 'did:plc:admin'), await dev())).status).toBe(200);
    const res = await handleRequest(post('list'), await dev({ BOOKMARK_DIDS: `did:plc:x, ${DID}` }));
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ bookmarks: [{ id: 'test-a', name: 'テスト', description: 'ためし', level: 11, gearGrade: 2 }] });
    expect(text).not.toContain('secret_flag');
  });

  it('適用と戻すが道を通して動き、無い節目は 404。対象は body でなく本人', async () => {
    const env = await dev({ BOOKMARK_DIDS: DID });
    expect((await handleRequest(post('apply', DID, { id: 'nope' }), env)).status).toBe(404);
    const res = await handleRequest(post('apply', DID, { id: 'test-a', did: 'did:plc:bob' }), env);
    expect([res.status, await res.json()]).toMatchObject([200, { active: { id: 'test-a' } }]);
    expect(pds.gs().flags).toEqual(['secret_flag']);
    expect((await handleRequest(post('restore'), env)).status).toBe(200);
    expect(pds.gs().flags).toEqual(['own']);
  });
});
