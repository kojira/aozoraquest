import { afterEach, describe, expect, it } from 'vitest';
import { setInteriors, type InteriorMap } from '@aozoraquest/core';
import { handleMove } from '../src/battle-resolver';
import { XP_EPOCH, type GameState } from '../src/game-state';
import { enemyWindow, tileEncounter } from '../src/world-token';
import { tutorialEnv } from './support/tutorial-env';

// 城の床は 3% で敵が出る。ただし encounterTier を付けた内部マップだけ (D-CASTLE-001)。
const DID = 'did:plc:castle';
const NOW = 1_700_000_000;
const SIZE = 16;
const castle = (terrain: string, encounterTier?: number): InteriorMap => ({
  id: 'castle', name: 'しろ', size: SIZE, tiles: new Uint8Array(SIZE * SIZE), parts: [{ terrain, name: 'ゆか', walkable: true }],
  ...(encounterTier !== undefined ? { encounterTier } : {}),
});

/** 出目が条件に合うマスへ、左どなりから 1 歩入る。 */
async function stepOnto(map: InteriorMap, hit: (roll: number) => boolean) {
  setInteriors([map], []);
  const env = await tutorialEnv(NOW);
  const index = Array.from(map.tiles.keys()).find((i) => i % SIZE > 0 && hit(tileEncounter(env, i % SIZE, Math.floor(i / SIZE), enemyWindow(NOW)).roll));
  if (index === undefined) throw new Error('条件に合う出目のマスが無い');
  const x = index % SIZE, y = Math.floor(index / SIZE);
  const state: GameState = { did: DID, activeQuests: [], power: 5, playerXp: 0, jobXp: {}, materials: {}, gear: [], mapId: map.id, x: x - 1, y, xpEpoch: XP_EPOCH, version: 1, updatedAt: '' };
  globalThis.fetch = (async (url: string) => {
    if (url.includes('plc.directory')) return Response.json({ id: DID, service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://user.fixture.invalid' }] });
    if (url.includes('getRecord') && url.includes('gameState')) return Response.json({ cid: 'r0', value: state });
    if (url.includes('getRecord') && url.includes('analysis')) return Response.json({ cid: 'd0', value: { archetype: 'warrior', rpgStats: { atk: 30, def: 25, agi: 15, int: 15, luk: 15 } } });
    if (url.includes('putRecord')) return Response.json({ cid: 'r1' });
    return Response.json({ error: 'RecordNotFound' }, { status: 400 });
  }) as typeof fetch;
  const res = await handleMove(env, DID, 1, 0, undefined, NOW);
  expect(res).toMatchObject({ mapId: map.id, x, y });
  expect(res.encounterFailed).toBeUndefined();
  return res;
}

describe.each(['castle-floor', 'castle-carpet'])('%s の敵', (terrain) => {
  const orig = globalThis.fetch;
  afterEach(() => { globalThis.fetch = orig; setInteriors(null, null); });

  it('encounterTier のある内部マップでは、出目が 0.03 より下のマスで出る', async () => {
    expect((await stepOnto(castle(terrain, 3), (r) => r < 0.03)).encounter).toBeDefined();
    expect((await stepOnto(castle(terrain, 3), (r) => r >= 0.03 && r < 0.05)).encounter).toBeUndefined();
  });

  it('encounterTier のない内部マップでは、同じマスでも出ない', async () => {
    expect((await stepOnto(castle(terrain), (r) => r < 0.03)).encounter).toBeUndefined();
  });
});
