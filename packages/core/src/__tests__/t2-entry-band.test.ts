/**
 * tier2 の入口 (D-T2ENTRY-001)。あぜみち → どんぐり の道 (地方 50・42) は、2 段目の装備でそろえた ふつうの 3 人でも越えられなかった
 * (通しプレイで 9 回全滅。sim-t2-road で 1 回越えるのに全滅 15 回)。1 戦ずつは勝てても、回復役・逃げ封じ・全体呪文・はめつのうた の
 * 強い敵が入口から混ざり、雇った仲間 (Lv2〜4) が 1 撃で倒れて起こせないまま削られていた。
 * - 敵の帯 (bands) は tier1 だけのものではない。地方の帯の表 (REGION_BANDS) に tier2 の入口 (50・42) を帯 1 として入れ、
 *   強い敵は データで bands を付けて入口に出さない (奥の地方には出る)
 * - ギルドの仲間の Lv は 街の tier と帯から (recruitTierLevel)。tier1 の帯 3 (こだま・あぜみち) は 10、tier2 は 11。tier3〜5 は本編で着く Lv (D-STORY-ROUTE-001)
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  MonsterDataError, REGION_BANDS, bandForRegion, dailyRecruits, randomPool, recruitTierLevel, setMonsterOverrides, summonMonster, tierForRegion, type MonsterDef,
} from '../index.js';
import { TEST_MONSTERS } from './helpers/monster-fixture.js';

const mon = (id: string, over: Partial<MonsterDef> = {}): MonsterDef => ({ id, name: id, species: 'slime', level: 1, tier: 1, stats: [7, 7, 7, 6, 10], hp: 6, drops: [], intro: 'て。', ...over });
const T1 = ['a', 'b', 'c'].map((id) => mon(id));

describe('tier2 の入口の帯 (D-T2ENTRY-001)', () => {
  afterEach(() => setMonsterOverrides(TEST_MONSTERS));

  it('あぜみち → どんぐり の tier2 の地方 (50・42) は帯 1。tier1 の帯はそのまま、表に無い tier2 以上の地方は帯なし (0)', () => {
    expect(tierForRegion(50)).toBe(2);
    expect(tierForRegion(42)).toBe(2);
    expect(bandForRegion(50)).toBe(1);
    expect(bandForRegion(42)).toBe(1);
    expect([17, 25, 26, 34, 33, 41, 49].map(bandForRegion)).toEqual([1, 1, 2, 3, 3, 3, 3]);
    for (let r = 0; r < 64; r++) if (tierForRegion(r) >= 2 && !(r in REGION_BANDS)) expect(bandForRegion(r), `r${r}`).toBe(0);
  });

  it('tier2 の敵も bands を持てる。入口 (帯 1) には bands に 1 の無い敵は出ず、帯なしの地方には全員が出る', () => {
    const t2 = [mon('weak1', { tier: 2 }), mon('weak2', { tier: 2 }), mon('weak3', { tier: 2 }), mon('strong', { tier: 2, bands: [2] })];
    setMonsterOverrides([...T1, ...t2]);
    expect(randomPool(2, 1).map((m) => m.id).sort()).toEqual(['weak1', 'weak2', 'weak3']);
    expect(randomPool(2, 0).map((m) => m.id).sort()).toEqual(['strong', 'weak1', 'weak2', 'weak3']);
    for (let seed = 0; seed < 300; seed++) expect(summonMonster(2, 1, seed, 1, seed, 0, undefined, undefined, bandForRegion(50)).def.id).not.toBe('strong');
  });

  it('帯を使う tier は、その帯ごとに ふつうの敵が 3 体以上いないと読み込めない (tier1 と同じ決まり)', () => {
    const t2 = [mon('weak1', { tier: 2 }), mon('weak2', { tier: 2 }), mon('s1', { tier: 2, bands: [2] }), mon('s2', { tier: 2, bands: [2] })];
    expect(() => setMonsterOverrides([...T1, ...t2])).toThrow(MonsterDataError);
    expect(() => setMonsterOverrides([...T1, mon('w', { tier: 2, bands: [4] })])).toThrow(/bands は/);
  });
});

describe('ギルドの仲間の Lv のはしご (D-T2ENTRY-001)', () => {
  it('tier1 は帯ごとに 2・4・10、tier2 は 11。tier3〜5 は本編で着く Lv の 14・18・22 (D-STORY-ROUTE-001)、tier6 は 17', () => {
    expect([1, 2, 3].map((b) => recruitTierLevel(1, b))).toEqual([2, 4, 10]);
    expect([2, 3, 4, 5, 6].map((t) => recruitTierLevel(t))).toEqual([11, 14, 18, 22, 17]);
    expect(recruitTierLevel(1)).toBe(2); // 帯を渡さなければ帯 1
    expect(recruitTierLevel(2, 1)).toBe(recruitTierLevel(2)); // tier2 以上は帯で変えない
  });

  it('あぜみち (tier1・帯 3) のギルドの候補は Lv10〜14、minLevel 10〜15', () => {
    for (let s = 0; s < 200; s++) for (const c of dailyRecruits({ seed: s, day: '2026-12-10', guild: 'g', roll: 0, tier: 1, band: 3, named: [], skip: [] })) {
      expect(c.level).toBeGreaterThanOrEqual(10);
      expect(c.level).toBeLessThanOrEqual(14);
      expect(c.minLevel).toBeGreaterThanOrEqual(10);
      expect(c.minLevel).toBeLessThanOrEqual(15);
    }
  });
});
