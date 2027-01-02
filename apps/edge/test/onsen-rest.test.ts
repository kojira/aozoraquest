/**
 * 温泉 (D-ONSEN-001)。宿屋と同じ /api/inn/rest を使う。
 * - 値段 0 でも回復し、応答の rested で休んだと分かる。倒れた仲間は起きない (D-REVIVE-001)
 * - 満タンなら rested = false で、state を書かない
 * - 湯船のマスにいなければ断り、何も書かない
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { setInteriors, type PartyRecruit } from '@aozoraquest/core';
import { handleInnRest } from '../src/inn-rest';
import { GS, guildRoom, makeEnv, NOW, pds, USER } from './support/party-env';

const member = (id: string, archetype: PartyRecruit['archetype']): PartyRecruit => ({ id, name: id, archetype, star: 2, minLevel: 1, line: 'よろしく。', xp: 0 });
const PARTY = { ids: ['g:k', 'g:m'], members: [member('g:k', 'warrior'), member('g:m', 'miko')] };
const AT_BATH = { mapId: 'g-town', x: 5, y: 5 };

describe('温泉に入る (D-ONSEN-001)', () => {
  const orig = globalThis.fetch;
  beforeAll(() => { setInteriors([{ ...guildRoom(), inn: { x: 5, y: 5, price: 0, kind: 'onsen' } }], []); });
  afterAll(() => { setInteriors(null, null); });
  afterEach(() => { globalThis.fetch = orig; });

  it('値段 0 でも主人公と生きている仲間が全快して rested になり、倒れた仲間は倒れたまま', async () => {
    const m = pds(GS({ ...AT_BATH, power: 0, carryHp: 3, carryMp: 1, party: { ...PARTY, hp: { 'g:k': 0, 'g:m': 3 }, mp: { 'g:m': 1 } } }));
    globalThis.fetch = m.fn;
    const r = await handleInnRest(await makeEnv(), USER, undefined, NOW);
    expect(r.inn).toEqual({ paid: 0, power: 0, rested: true });
    expect(r.downed?.count).toBe(1);
    expect(m.gs()).not.toHaveProperty('carryHp');
    expect(m.gs()).not.toHaveProperty('carryMp');
    expect(m.gs().party?.hp).toEqual({ 'g:k': 0 });
    expect(m.gs().party?.mp).toBeUndefined();
  });

  it('満タンなら rested = false で、state を書かない', async () => {
    const seed = GS({ ...AT_BATH, party: PARTY });
    const m = pds(seed);
    globalThis.fetch = m.fn;
    const r = await handleInnRest(await makeEnv(), USER, undefined, NOW);
    expect(r.inn).toEqual({ paid: 0, power: 9, rested: false });
    expect(m.gs()).toBe(seed);
  });

  it('湯船のマスにいなければ断り、回復しない', async () => {
    const seed = GS({ ...AT_BATH, x: 4, carryHp: 3 });
    const m = pds(seed);
    globalThis.fetch = m.fn;
    await expect(handleInnRest(await makeEnv(), USER, undefined, NOW)).rejects.toMatchObject({ code: 'not_at_inn', status: 400 });
    expect(m.gs()).toBe(seed);
  });
});
