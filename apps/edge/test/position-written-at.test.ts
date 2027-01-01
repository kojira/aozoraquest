/**
 * 位置を書いた時刻 (positionAt。D-DEVPLAY-BUGS-004 M-R7)。切れた位置の署名は、これより後に発行されたときだけ続きに使える。
 *   - 位置を決める書き込みは、**値が変わらなくても**全部で進む (1 か所でも漏れると、負ける前の場所へ戻れてしまう)
 *   - 投稿・しらべる など位置を決めない書き込みでは進まない (歩いて投稿して長く止まった人を戻さない)
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BASE_PALETTE, setInteriors, setMonsterOverrides, setStory, storyBattleById, worldOverlay, type InteriorMap, type MonsterDef } from '@aozoraquest/core';
import { TEST_MONSTERS } from '../../../packages/core/src/__tests__/helpers/monster-fixture';
import { handleMove, handleTeleport, handleTurn, initialPosition, sealEncounter, type ResolverEnv } from '../src/battle-resolver';
import { handleSearch } from '../src/field-search';
import { readModifyWrite, readModifyWriteInPlace, type GameState } from '../src/game-state';
import { handleInnRest } from '../src/inn-rest';
import { POSITION_TOKEN_TTL_SEC, signPosition } from '../src/world-token';
import { DIAG, GS, NOW, USER, makeEnv, resolverMock } from './support/resolver-env';

const CAVE = 'cave-at';
const plains = () => new Uint8Array(144).fill(BASE_PALETTE.indexOf('plains'));
const iso = (sec: number) => new Date(sec * 1000).toISOString();
const IDLE = POSITION_TOKEN_TTL_SEC + 120;
const boss: MonsterDef = { id: 'boss', name: 'boss', species: 'slime', storyOnly: true, tier: 1, level: 99, hp: 9999, stats: [999, 999, 999, 1, 1], drops: [], intro: 'て。' };
const story = (scripted: boolean) => ({ battles: [{ id: 'b-boss', monsterId: 'boss', count: 1, winFlag: 'w', loseFlag: 'l', canFlee: false, ...(scripted ? { scripted: true } : {}) }] });

async function fightUntilEnd(env: ResolverEnv, state: GameState, at: { mapId?: string; x: number; y: number }, now: number) {
  const enc = await sealEncounter(env, USER, state, at.x, at.y, 1, now, undefined, undefined, at.mapId, storyBattleById('b-boss'));
  return async () => {
    for (let turn = 0; turn < 20; turn++) {
      const r = await handleTurn(env, USER, enc.battleId, turn, 'attack', now);
      if (r.outcome !== 'ongoing') return r;
    }
    throw new Error('決着しない');
  };
}

describe('位置を書いた時刻', () => {
  const orig = globalThis.fetch;
  const town = worldOverlay().towns[0]!;
  const cave = (over: Partial<InteriorMap> = {}): InteriorMap => ({ id: CAVE, name: 'ほらあな', size: 12, tiles: plains(), tier: 0, ...over }) as InteriorMap;
  beforeEach(() => { setInteriors([cave()], null); setMonsterOverrides([...TEST_MONSTERS, boss]); setStory(story(false)); });
  afterEach(() => { globalThis.fetch = orig; setInteriors(null, null); setStory(null); setMonsterOverrides(TEST_MONSTERS); });

  async function world(over: Partial<GameState>) {
    const env = await makeEnv();
    const m = resolverMock({ diagnosis: DIAG, gameState: GS({ updatedAt: iso(NOW - 60), positionAt: iso(NOW - 60), ...over }) });
    globalThis.fetch = m.fn;
    return { env, m, state: () => m.store.get('gs')!.value as GameState };
  }
  const token = (env: ResolverEnv, mapId: string, x: number, y: number, iat = NOW) => signPosition(env, { did: USER, mapId, x, y, counter: 1, iat });

  // どれも、書いたあとの位置が書く前と同じになるように始める (値の差では気づけない場合)。
  const home = { x: town.x, y: town.y, lastTown: { x: town.x, y: town.y } };
  const inCave = { mapId: CAVE, x: 4, y: 4, lastTown: { x: town.x, y: town.y } };
  it.each<[string, Partial<GameState>, (env: ResolverEnv, s: GameState) => Promise<unknown>]>([
    ['負けて同じ街へ戻る', home, async (env, s) => { expect((await (await fightUntilEnd(env, s, home, NOW))()).outcome).toBe('lose'); }],
    ['台本負けでその場に残る', inCave, async (env, s) => { setStory(story(true)); expect((await (await fightUntilEnd(env, s, inCave, NOW))()).position).toEqual({ x: 4, y: 4 }); }],
    ['フィールドの街に入る', home, (env) => handleMove(env, USER, 0, 1, token(env, 'world', town.x, town.y - 1), NOW)],
    ['そらのはねで同じ街へ飛ぶ', { ...home, materials: { 'sky-feather': 1 } }, (env) => handleTeleport(env, USER, town.x, town.y, NOW)],
    ['扉を通る', inCave, (env) => {
      setInteriors([cave()], [{ from: { mapId: 'world', x: town.x, y: town.y }, to: { mapId: CAVE, x: 4, y: 4 } }]);
      return handleMove(env, USER, 0, 1, token(env, 'world', town.x, town.y - 1), NOW);
    }],
    ['端から外へ出る', home, (env) => {
      setInteriors([cave({ exitTo: { mapId: 'world', x: town.x, y: town.y } })], null);
      return handleMove(env, USER, -1, 0, token(env, CAVE, 0, 4), NOW);
    }],
    ['宿に泊まる', { ...inCave, power: 9, carryHp: 1 }, async (env) => {
      setInteriors([cave({ inn: { x: 4, y: 4, price: 3 } })], null);
      expect((await handleInnRest(env, USER, token(env, CAVE, 4, 4), NOW)).inn?.paid).toBe(3);
    }],
  ])('%s: 位置の値が変わらなくても進む', async (_name, over, write) => {
    const w = await world(over);
    const before = w.state();
    await write(w.env, before);
    const after = w.state();
    expect([after.mapId ?? 'world', after.x, after.y]).toEqual([before.mapId ?? 'world', before.x, before.y]);
    expect(after.positionAt).toBe(iso(NOW));
  });

  it('歩いたあとに位置を決めない書き込みがあっても、見えている場所から続けられる', async () => {
    const w = await world({ ...inCave, power: 50 });
    await handleSearch(w.env, USER, token(w.env, CAVE, 7, 7, NOW), NOW + 5);
    await readModifyWriteInPlace(w.env, USER, (cur) => ({ ...cur, power: cur.power + 1 }), { now: NOW + 9 });
    expect(w.state()).toMatchObject({ updatedAt: iso(NOW + 9), positionAt: iso(NOW - 60) });
    const r = await handleMove(w.env, USER, 1, 0, token(w.env, CAVE, 7, 7, NOW), NOW + IDLE);
    expect(r).toMatchObject({ x: 8, y: 7 });
    expect(r.resynced).toBeUndefined();
  });

  it('positionAt の無い古い state は updatedAt で見て、次の書き込みで引きつぐ', async () => {
    const w = await world({ ...inCave, positionAt: undefined });
    await readModifyWriteInPlace(w.env, USER, (cur) => ({ ...cur, power: 1 }), { now: NOW });
    expect(w.state().positionAt).toBe(iso(NOW - 60));
  });

  it('位置を決めないはずの書き込みで位置が変わっていたら、そこでも進む', async () => {
    const w = await world(inCave);
    await readModifyWriteInPlace(w.env, USER, (cur) => ({ ...cur, x: 9 }), { now: NOW });
    expect(w.state().positionAt).toBe(iso(NOW));
  });

  it('同じ秒に位置が書かれていたら続けない。続けた直後に歩いた署名は、次に止まっても続けられる', async () => {
    const w = await world(inCave);
    await readModifyWrite(w.env, USER, (cur) => ({ ...cur }), { now: NOW });
    expect((await handleMove(w.env, USER, 1, 0, token(w.env, CAVE, 7, 7, NOW), NOW + IDLE)).resynced).toBe(true);
    const on = await handleMove(w.env, USER, 1, 0, token(w.env, CAVE, 7, 7, NOW + 1), NOW + IDLE);
    expect(on).toMatchObject({ x: 8, y: 7 });
    expect(await handleMove(w.env, USER, 1, 0, on.token, NOW + IDLE * 2)).toMatchObject({ x: 9, y: 7 });
  });

  it('戦闘中に切れた署名で歩いても、負けたあとは戦う前の署名で戻れない', async () => {
    const w = await world({ ...inCave });
    const finish = await fightUntilEnd(w.env, w.state(), { mapId: CAVE, x: 7, y: 7 }, NOW + IDLE);
    expect(await handleMove(w.env, USER, 1, 0, token(w.env, CAVE, 7, 7, NOW), NOW + IDLE)).toMatchObject({ x: 8, y: 7 });
    expect((await finish()).outcome).toBe('lose');
    const r = await handleMove(w.env, USER, 1, 0, token(w.env, CAVE, 7, 7, NOW + 9), NOW + IDLE + 1);
    expect(r).toMatchObject({ x: town.x, y: town.y, resynced: true });
    expect(r.mapId).toBeUndefined();
  });

  it.each([
    ['503', () => new Response(JSON.stringify({ error: 'Unavailable' }), { status: 503 })],
    ['CAS の上限', () => new Response(JSON.stringify({ error: 'InvalidSwap' }), { status: 400 })],
  ])('続きの保存に失敗しても (%s)、動かさずに保存の位置を返し、次から歩ける', async (_name, fail) => {
    const w = await world(inCave);
    globalThis.fetch = (async (url: string, init?: RequestInit) => (url.includes('putRecord') ? fail() : w.m.fn(url, init))) as typeof fetch;
    const r = await handleMove(w.env, USER, 1, 0, token(w.env, CAVE, 7, 7), NOW + IDLE);
    expect(r).toMatchObject({ mapId: CAVE, x: 4, y: 4, resynced: true });
    expect(await handleMove(w.env, USER, 1, 0, r.token, NOW + IDLE + 1)).toMatchObject({ x: 5, y: 4 });
  });

  it('保存の位置も読めないときは、位置を作らず失敗にする', async () => {
    const w = await world({ ...initialPosition() });
    globalThis.fetch = (async () => new Response('{}', { status: 503 })) as unknown as typeof fetch;
    await expect(handleMove(w.env, USER, 1, 0, token(w.env, CAVE, 7, 7), NOW + IDLE)).rejects.toThrow();
  });
});
