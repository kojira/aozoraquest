/** 節目: 本人の地図のメモと装備の控え・置きかえ・戻し (D-BOOKMARK-001)。サーバーと PDS は作り物。 */
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { Agent } from '@atproto/api';
import { worldOverlay } from '@aozoraquest/core';

const fake = vi.hoisted(() => ({
  active: null as { id: string; at: string } | null,
  state: {} as Record<string, unknown>,
  calls: [] as string[],
  fail: null as string | null,
  backupLost: false,
  /** その操作がサーバーで終わった直後に、ほかのタブがすること。 */
  during: {} as Record<string, () => void>,
}));
vi.mock('./world-authoring', () => ({ loadAuthoredWorld: vi.fn(async () => {}) }));
vi.mock('./world-server', () => ({
  callEdge: vi.fn(async (_a: unknown, _lxm: string, path: string, body: { id?: string }) => {
    const op = path.split('/').pop()!;
    fake.calls.push(op);
    if (fake.fail === op) throw new Error(`${op} failed`);
    if (op === 'apply') fake.active = { id: body.id!, at: `at-${body.id}` };
    if (op === 'restore') fake.active = null;
    fake.during[op]?.();
    return { active: fake.active, hasBackup: fake.active !== null && !fake.backupLost };
  }),
  serverState: vi.fn(async () => ({ state: fake.state, initialized: true })),
}));

import { applyBookmark, restoreBookmark } from './bookmark';
import { COL } from './collections';

const DID = 'did:test:bookmark';
const town = worldOverlay().towns[0]!;
const WORLD = `${COL.world}/self`, GEAR = `${COL.gear}/self`, COPY = `${COL.world}/bookmark-backup`;
const original = { world: { $type: COL.world, x: 7, y: 8, regions: [3], extra: 'keep' }, gear: { $type: COL.gear, weapon: 'c-old' } };
let store: Map<string, Record<string, unknown>>;
let cids: Map<string, string>;
let n = 0;
/** PDS に書く (書くたびに CID が変わる)。 */
const put = (k: string, v: Record<string, unknown>) => { store.set(k, structuredClone(v)); cids.set(k, `cid-${++n}`); };
const key = (p: { collection: string; rkey: string }) => `${p.collection}/${p.rkey}`;
const agent = { assertDid: DID, com: { atproto: { repo: {
  getRecord: async (p: { collection: string; rkey: string }) => {
    const value = store.get(key(p));
    if (!value) throw Object.assign(new Error('RecordNotFound'), { name: 'RecordNotFoundError' });
    return { data: { value: structuredClone(value), cid: cids.get(key(p)) } };
  },
  putRecord: async (p: { collection: string; rkey: string; record: Record<string, unknown> }) => { put(key(p), p.record); return { data: {} }; },
  deleteRecord: async (p: { collection: string; rkey: string; swapRecord?: string }) => {
    if (p.swapRecord && store.has(key(p)) && cids.get(key(p)) !== p.swapRecord) throw new Error('InvalidSwap');
    store.delete(key(p));
    return { data: {} };
  },
} } } } as unknown as Agent;

beforeEach(() => {
  store = new Map(); cids = new Map(); fake.during = {};
  put(WORLD, original.world); put(GEAR, original.gear);
  fake.active = null; fake.calls = []; fake.fail = null; fake.backupLost = false;
  fake.state = { x: 3, y: 4, mapId: 'inside', lastTown: { x: town.x, y: town.y }, questsDone: [], pieces: [{ rkey: 'bm-test-a-hero-weapon', itemId: 'w', level: 0 }, { rkey: 'bm-test-a-ally0-armor', itemId: 'a', level: 0 }] };
});

describe('節目の本人の記録', () => {
  test('適用すると地図のメモと装備が節目のものになり、戻すと元と同じになって控えは消える', async () => {
    await applyBookmark(agent, DID, 'test-a');
    expect(store.get(WORLD)).toMatchObject({ x: town.x, y: town.y, lastTownX: town.x, visitedTowns: [{ x: town.x, y: town.y }], gotStarterFeather: true });
    expect(store.get(GEAR)).toMatchObject({ weapon: 'bm-test-a-hero-weapon' });
    expect(store.get(GEAR)).not.toHaveProperty('armor'); // 仲間の装備を主人公に着せない
    expect(await restoreBookmark(agent, DID)).toEqual({ localRestored: true });
    expect(store.get(WORLD)).toEqual(original.world);
    expect(store.get(GEAR)).toEqual(original.gear);
    expect(store.has(COPY)).toBe(false);
  });

  test('2 つ目の節目に移っても、控えは最初の元データのまま', async () => {
    await applyBookmark(agent, DID, 'test-a');
    await applyBookmark(agent, DID, 'test-b');
    await restoreBookmark(agent, DID);
    expect(store.get(WORLD)).toEqual(original.world);
  });

  test('記録が無かった人は、戻すと無い状態に戻る', async () => {
    store.clear();
    await applyBookmark(agent, DID, 'test-a');
    await restoreBookmark(agent, DID);
    expect([...store.keys()]).toEqual([]);
  });

  test('サーバーの適用が失敗したら、本人の記録は変えない', async () => {
    fake.fail = 'apply';
    await expect(applyBookmark(agent, DID, 'test-a')).rejects.toThrow('apply failed');
    expect(store.get(WORLD)).toEqual(original.world);
    expect(store.get(GEAR)).toEqual(original.gear);
  });

  test('サーバーを戻せなかったときは控えが残り、もう一度押せば戻る', async () => {
    await applyBookmark(agent, DID, 'test-a');
    fake.fail = 'restore';
    await expect(restoreBookmark(agent, DID)).rejects.toThrow('restore failed');
    expect(store.has(COPY)).toBe(true);
    fake.fail = null;
    expect(await restoreBookmark(agent, DID)).toEqual({ localRestored: true });
    expect(store.get(WORLD)).toEqual(original.world);
  });

  test('戻している間にほかのタブが控えを取り直したら、その新しい控えは消さない', async () => {
    await applyBookmark(agent, DID, 'test-a');
    fake.during.restore = () => put(COPY, { world: { x: 99 }, gear: null, savedAt: 'new' });
    await restoreBookmark(agent, DID);
    expect(store.get(COPY)).toMatchObject({ savedAt: 'new' });
  });

  test('節目にいないときの「戻す」は、ほかのタブが適用の途中かもしれないので、控えを消さない', async () => {
    put(COPY, { world: original.world, gear: original.gear, savedAt: 'kept' });
    await restoreBookmark(agent, DID);
    expect(store.has(COPY)).toBe(true);
  });

  test.each([['別の控えに変わった', () => put(COPY, { world: null, gear: null, savedAt: 'other' })], ['消えた', () => { store.delete(COPY); }]])('適用の途中で控えが%sら、本人の記録を上書きせずに止める', async (_n, change) => {
    fake.during.apply = change;
    await expect(applyBookmark(agent, DID, 'test-a')).rejects.toThrow('ほかのタブの操作と重なりました');
    expect(store.get(WORLD)).toEqual(original.world);
    expect(store.get(GEAR)).toEqual(original.gear);
  });

  test('サーバーの控えが無ければ、本人の記録だけを先に戻さない', async () => {
    await applyBookmark(agent, DID, 'test-a');
    fake.backupLost = true;
    fake.fail = 'restore'; // 控えの無いサーバーは断る
    await expect(restoreBookmark(agent, DID)).rejects.toThrow();
    expect(store.get(GEAR)).toMatchObject({ weapon: 'bm-test-a-hero-weapon' });
    expect(store.has(COPY)).toBe(true);
  });

  test('節目にいるのに控えが無ければ、別の節目には移らない。戻すとサーバーだけ戻したと分かる', async () => {
    await applyBookmark(agent, DID, 'test-a');
    store.delete(COPY);
    fake.calls = [];
    await expect(applyBookmark(agent, DID, 'test-b')).rejects.toThrow('控えが見つかりません');
    expect(fake.calls).not.toContain('apply');
    expect(await restoreBookmark(agent, DID)).toEqual({ localRestored: false });
  });
});
