/**
 * 8〜10 章の道 (D-T3ALLY-001)。
 * 通しプレイ D-DEVPLAY-004 で、おにび → さかみち を 28 回全滅した。sim (sim-t2-road ROUTE=os) で、用意した人 (主人公はその段の 1 式・
 * 仲間 3 人はギルドで雇い 残った魔石で買う) でも 36 回。1 戦ごとの勝ちが 78〜88% で、道の 42 戦を続けて越えられなかった。
 * - 道の敵の倍率 (tier3・4) を下げ、1 発を軽くして 長く戦う形にした。用意した人 1.0 回・1 段下 7.4 回 (装備の壁は残す)。
 * - ギルドの貸し出しを tier3 から先も「町の段 − 1」にした (おにび 2・さかみち 3・おおわし 4・やまねこ 5)。
 */
import { describe, expect, it } from 'vitest';
import { BATTLE_TUNING, guildIssueGrade, guildIssuedGear, jobGradeSet, tierForRegion, townShopGrade, worldOverlay } from '../index.js';

const town = (name: string) => worldOverlay().towns.find((t) => t.name === name)!;

describe('8〜10 章の道の敵 (D-T3ALLY-001)', () => {
  it('tier3・4 の道の敵は 1 発を軽く・HP 寄り (tier3 0.55・3.25、tier4 0.3・4.5)。tier5・6 は変えない', () => {
    expect(BATTLE_TUNING.monsterTierScale[3]).toEqual({ stat: 0.55, hp: 3.25 });
    expect(BATTLE_TUNING.monsterTierScale[4]).toEqual({ stat: 0.3, hp: 4.5 });
    expect(BATTLE_TUNING.monsterTierScale[5]).toEqual({ stat: 0.85, hp: 6 });
    expect(BATTLE_TUNING.monsterTierScale[6]).toEqual({ stat: 0.6, hp: 7.5 });
  });
});

describe('tier3 から先のギルドの貸し出し (D-T3ALLY-001)', () => {
  it('tier3 から先のギルドは 町の段 − 1 を貸す (dev の敵の顔ぶれで おにび 2・さかみち 3・おおわし 4・やまねこ 5)', () => {
    expect(guildIssueGrade(town('おにびの関'))).toBe(2);
    const later = worldOverlay().towns.filter((x) => tierForRegion(x.region) >= 3);
    expect(later.length).toBeGreaterThan(0);
    for (const t of later) expect(guildIssueGrade(t), t.name).toBe(townShopGrade(t) - 1);
  });

  it('貸すのは その段の 1 式 (jobGradeSet) の品', () => {
    const g = guildIssuedGear('warrior', 3);
    const id = (p: (typeof g)['weapon']) => (typeof p === 'string' ? p : p?.id);
    expect(id(g.weapon)).toBeDefined();
    for (const slot of ['weapon', 'armor'] as const) if (g[slot]) expect(jobGradeSet('warrior', 3)).toContain(id(g[slot]));
  });
});
