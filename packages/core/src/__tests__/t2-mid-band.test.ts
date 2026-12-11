/**
 * 5〜7 章の道 (D-T2MID-001)。
 * - たかねの砦 のまわり (地方 37) は 帯 2: いただき → けものみち の道のまんなかで、帯 3 だけの強い敵 (よるのコウモリ・べにヒカリダケ・いわヤドカリ) は出ない。
 * - いしだたみ (44)・いただき (36)・けものみち (29) は 帯なしのまま (6・7 章の依頼の敵 よるのコウモリ・いわヤドカリ が出る)。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { bandForRegion, randomPool, setMonsterOverrides, tierForRegion, worldOverlay, type MonsterDef } from '../index.js';
import { TEST_MONSTERS } from './helpers/monster-fixture.js';

const mon = (id: string, over: Partial<MonsterDef> = {}): MonsterDef => ({ id, name: id, species: 'slime', level: 1, tier: 2, stats: [7, 7, 7, 6, 10], hp: 6, drops: [], intro: 'て。', ...over });
const regionOfTown = (name: string) => worldOverlay().towns.find((t) => t.name === name)!.region;

describe('たかねの砦 のまわり (地方 37) の帯 (D-T2MID-001)', () => {
  afterEach(() => setMonsterOverrides(TEST_MONSTERS));

  it('地方 37 (たかねの砦) は tier2 の帯 2。いしだたみ・いただき・けものみち は帯なし', () => {
    expect(regionOfTown('たかねの砦')).toBe(37);
    expect(tierForRegion(37)).toBe(2);
    expect(bandForRegion(37)).toBe(2);
    for (const name of ['いしだたみの宿場', 'いただきの関', 'けものみちの砦']) expect(bandForRegion(regionOfTown(name)), name).toBe(0);
  });

  it('帯 2 の地方 37 には bands [3] の敵が出ず、いただき (36) と けものみち (29) には出る', () => {
    const t1 = ['a', 'b', 'c'].map((id) => mon(id, { tier: 1 }));
    const t2 = [mon('w1'), mon('w2'), mon('w3'), mon('raven', { bands: [2, 3] }), mon('bat', { bands: [3], spawnWeight: 0.1 }), mon('crab', { bands: [3], spawnWeight: 0.8 })];
    setMonsterOverrides([...t1, ...t2]);
    const takane = randomPool(2, bandForRegion(37)).map((m) => m.id);
    expect(takane).toContain('raven');
    expect(takane).not.toContain('bat');
    expect(takane).not.toContain('crab');
    for (const r of [36, 29]) expect(randomPool(2, bandForRegion(r)).map((m) => m.id), `r${r}`).toEqual(expect.arrayContaining(['bat', 'crab']));
  });
});
