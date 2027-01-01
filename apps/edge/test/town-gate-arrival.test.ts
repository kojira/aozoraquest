import { afterEach, describe, expect, it } from 'vitest';
import { BASE_PALETTE, WORLD_MAP_ID, isWalkableAt, setInteriors, townAt, worldOverlay, wrap, type Gate, type InteriorMap } from '@aozoraquest/core';
import { handleMove } from '../src/battle-resolver';
import { XP_EPOCH, type GameState } from '../src/game-state';
import { tutorialEnv } from './support/tutorial-env';

// 町のマスとは別の入口 (やまねこの砦・おおわしの砦・はてしの灯台) から入っても、その町に着いたことにする (D-DEVPLAY-BUGS-003 M-R4)。
const DID = 'did:plc:tutorial';
const NOW = 1_700_000_000;
const SIZE = 8;
const TOWN = worldOverlay().towns[0]!;
const fort = (over: Partial<InteriorMap> = {}): InteriorMap => ({
  id: 'fort', name: 'とりで', size: SIZE, tiles: new Uint8Array(SIZE * SIZE).fill(BASE_PALETTE.indexOf('plains')),
  shop: { x: 2, y: 2, name: 'みせ', town: { x: TOWN.x, y: TOWN.y } }, ...over,
});

/** 町のマスではない入口と、その 1 つ左の立ち位置。 */
function sideEntrance(): { x: number; y: number } {
  for (let d = 5; d < 60; d++) {
    const x = wrap(TOWN.x + d), y = TOWN.y;
    if (isWalkableAt(x, y) && isWalkableAt(wrap(x - 1), y) && !townAt(x, y) && !townAt(wrap(x - 1), y)) return { x, y };
  }
  throw new Error('入口にできるマスが無い');
}

async function enter(gate: Gate, from: { x: number; y: number }, over: Partial<GameState> = {}) {
  let state = { did: DID, activeQuests: [], power: 5, playerXp: 0, jobXp: {}, materials: {}, gear: [], xpEpoch: XP_EPOCH, version: 1, updatedAt: '', lastTown: { x: 1, y: 1 }, carryHp: 5, ...from, ...over } as GameState;
  let rev = 0;
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    if (url.includes('getRecord') && url.includes('gameState')) return Response.json({ cid: `r${rev}`, value: state });
    if (url.includes('putRecord')) { state = (JSON.parse(init.body as string) as { record: GameState }).record; return Response.json({ cid: `r${++rev}` }); }
    return Response.json({ error: 'RecordNotFound' }, { status: 400 });
  }) as typeof fetch;
  const res = await handleMove(await tutorialEnv(NOW), DID, 1, 0, undefined, NOW);
  return { res, state };
}

describe('町のマスではない入口から町の中へ入る', () => {
  const orig = globalThis.fetch;
  afterEach(() => { globalThis.fetch = orig; setInteriors(null, null); });

  it('その町のマスを townArrival と lastTown にする (回復はしない)', async () => {
    const at = sideEntrance();
    const gate: Gate = { from: { mapId: WORLD_MAP_ID, ...at }, to: { mapId: 'fort', x: 4, y: 4 } };
    setInteriors([fort()], [gate]);
    const { res, state } = await enter(gate, { x: wrap(at.x - 1), y: at.y });
    expect(res).toMatchObject({ mapId: 'fort', x: 4, y: 4, townArrival: { x: TOWN.x, y: TOWN.y } });
    expect(res.healed).toBeUndefined();
    expect(state).toMatchObject({ mapId: 'fort', lastTown: { x: TOWN.x, y: TOWN.y }, carryHp: 5 });
  });

  it('町でない内部マップ (洞くつなど) へ入っても到着にしない', async () => {
    const at = sideEntrance();
    const gate: Gate = { from: { mapId: WORLD_MAP_ID, ...at }, to: { mapId: 'fort', x: 4, y: 4 } };
    setInteriors([fort({ shop: undefined })], [gate]);
    const { res, state } = await enter(gate, { x: wrap(at.x - 1), y: at.y });
    expect(res.mapId).toBe('fort');
    expect(res.townArrival).toBeUndefined();
    expect(state.lastTown).toEqual({ x: 1, y: 1 });
  });

  it('町の中のマップどうしの移動は到着にしない', async () => {
    const gate: Gate = { from: { mapId: 'fort', x: 5, y: 4 }, to: { mapId: 'cellar', x: 4, y: 4 } };
    setInteriors([fort(), fort({ id: 'cellar', shop: undefined, exitTo: { mapId: 'fort', x: 4, y: 4 } })], [gate]);
    const { res, state } = await enter(gate, { x: 4, y: 4 }, { mapId: 'fort' });
    expect(res.mapId).toBe('cellar');
    expect(res.townArrival).toBeUndefined();
    expect(state.lastTown).toEqual({ x: 1, y: 1 });
  });
});
