/**
 * 4 章 かすみ と tier2 の入口 (D-T2HUB-001)。
 * - かすみ (地方 43) は帯 2: 見張りガラス・きりミミズク (4 章の依頼の敵) は出て、帯 3 だけの強い敵は出ない。いただき (36)・いしだたみ (44) は帯なし
 * - ギルドの貸し出し: 帯 3 の tier1 と tier2 以上のギルドは ギルドの段の 武器と胴 を貸す。ふたば・ほむら (帯 1・2) は貸さない
 * - 自分の品を着た部位の貸し出しは返す。着ている形は 自分の品 + 空いた部位の貸し出し
 * - 装備できる職 (仲間の装備画面の「要: …」)
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  EQUIPMENT_BY_ID, ARCHETYPES, bandForRegion, canEquip, equipJobsOf, guildIssueGrade, guildIssuedGear, issuedAfterEquip, jobGradeSet, partyDefsOf, randomPool,
  setMonsterOverrides, setShopOverrides, tierForRegion, townShopGrade, withIssuedGear, worldOverlay, type MonsterDef,
} from '../index.js';
import { TEST_MONSTERS } from './helpers/monster-fixture.js';

const mon = (id: string, over: Partial<MonsterDef> = {}): MonsterDef => ({ id, name: id, species: 'slime', level: 1, tier: 1, stats: [7, 7, 7, 6, 10], hp: 6, drops: [], intro: 'て。', ...over });
const town = (name: string) => worldOverlay().towns.find((t) => t.name === name)!;

describe('かすみ (地方 43) の帯 (D-T2HUB-001)', () => {
  afterEach(() => setMonsterOverrides(TEST_MONSTERS));

  it('地方 43 は帯 2。36・44 (危険 5) は帯なしのまま', () => {
    expect(tierForRegion(43)).toBe(2);
    expect(bandForRegion(43)).toBe(2);
    expect(bandForRegion(36)).toBe(0);
    expect(bandForRegion(44)).toBe(0);
  });

  it('帯 2 には bands [2,3] の敵 (見張りガラス・きりミミズク) が出て、bands [3] の敵は出ない', () => {
    const t1 = ['a', 'b', 'c'].map((id) => mon(id));
    const t2 = [mon('w1', { tier: 2 }), mon('w2', { tier: 2 }), mon('w3', { tier: 2 }), mon('raven', { tier: 2, bands: [2, 3] }), mon('owl', { tier: 2, bands: [2, 3] }), mon('crab', { tier: 2, bands: [3] })];
    setMonsterOverrides([...t1, ...t2]);
    const ids = randomPool(2, bandForRegion(43)).map((m) => m.id);
    expect(ids).toContain('raven');
    expect(ids).toContain('owl');
    expect(ids).not.toContain('crab');
  });
});

describe('ギルドの貸し出し (D-T2HUB-001)', () => {
  it('帯 3 の tier1 (こだま・あぜみち・ななくさ・むぎばたけ) と tier2 は貸す。ふたば・ほむら は貸さない。tier3 から先は 町の段 − 1 (D-T3ALLY-001)', () => {
    expect(guildIssueGrade(town('ふたばの村'))).toBe(0);
    expect(guildIssueGrade(town('ほむらの街'))).toBe(0);
    expect(guildIssueGrade(town('あぜみちの里'))).toBe(1);
    // 壁の手前の店 (jobSet。D-EARLY-003) は 1 つ上の段 = 店の段 (townShopGrade) と同じ
    const aze = town('あぜみちの里');
    setShopOverrides([{ x: aze.x, y: aze.y, jobSet: true }]);
    expect(guildIssueGrade(aze)).toBe(2);
    setShopOverrides(null);
    expect(guildIssueGrade(town('むぎばたけの里'))).toBe(1);
    expect(guildIssueGrade(town('きつつきの杜'))).toBe(2);
    expect(guildIssueGrade(town('かすみの街'))).toBe(2);
    expect(guildIssueGrade(undefined)).toBe(0);
    const later = worldOverlay().towns.filter((t) => tierForRegion(t.region) >= 3);
    expect(later.length).toBeGreaterThan(0);
    for (const t of later) expect(guildIssueGrade(t), t.name).toBe(townShopGrade(t) - 1);
  });

  it('貸すのは その職の その段の 1 式 (jobGradeSet) の 武器と胴。職が着られる品', () => {
    for (const a of ARCHETYPES) {
      const g = guildIssuedGear(a, 2);
      for (const slot of ['weapon', 'armor'] as const) {
        const p = g[slot];
        if (!p) continue;
        const id = typeof p === 'string' ? p : p.id;
        expect(jobGradeSet(a, 2)).toContain(id);
        expect(canEquip(a, EQUIPMENT_BY_ID[id]!)).toBe(true);
      }
      expect(Object.keys(g).every((s) => s === 'weapon' || s === 'armor')).toBe(true);
    }
    expect(guildIssuedGear('guardian', 0)).toEqual({});
  });

  it('自分の品を着た部位の貸し出しは返す。着ている形は 自分の品 + 空いた部位の貸し出し', () => {
    const lent = { weapon: { id: 'wp-sword-g2', level: 0 }, armor: { id: 'ar-iron', level: 0 } };
    const own = { weapon: { id: 'wp-travel-sword', level: 3 } };
    expect(issuedAfterEquip(lent, own)).toEqual({ armor: lent.armor });
    expect(issuedAfterEquip({ weapon: lent.weapon }, own)).toBeUndefined();
    expect(withIssuedGear(own, lent)).toEqual({ ...own, armor: lent.armor });
    expect(withIssuedGear(undefined, undefined)).toBeUndefined();
  });

  it('partyDefsOf は 貸し出しを足した装備を返す (戦闘・フィールド・画面が同じ形)', () => {
    const lent = { weapon: { id: 'wp-sword-g2', level: 0 }, armor: { id: 'ar-iron', level: 0 } };
    const m = { id: 'g:x', name: 'ユキノ', archetype: 'guardian' as const, star: 1 as const, minLevel: 1, line: 'よろしく。', xp: 0 };
    const [a] = partyDefsOf({ ids: [m.id], members: [m], gear: { [m.id]: { armor: { id: 'ar-cloth', level: 1 } } }, issued: { [m.id]: lent } }, () => undefined, 1);
    expect(a!.gear).toEqual({ armor: { id: 'ar-cloth', level: 1 }, weapon: lent.weapon });
  });
});

describe('装備できる職 (D-T2HUB-001 / I-29)', () => {
  it('職の専用品は その職だけ。共用の品は みんな', () => {
    const harp = Object.values(EQUIPMENT_BY_ID).find((e) => e.jobOnly === 'bard')!;
    expect(equipJobsOf(harp, ARCHETYPES)).toEqual(['bard']);
    const common = Object.values(EQUIPMENT_BY_ID).find((e) => e.kind === 'common')!;
    expect(equipJobsOf(common, ARCHETYPES)).toHaveLength(ARCHETYPES.length);
  });
});
