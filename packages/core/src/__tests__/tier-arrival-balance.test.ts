/**
 * 地方3〜6 を「ふつうに着く Lv」に合わせる (D-BALANCE-005)。
 * 本編を歩く sim (16 職・1 日 15 投稿・ランクで仲間の数) で、地方3〜6 の街に着く主人公の Lv は 18・21・25・28 (仲間 3 人)。
 * おすすめ (TIER_RECOMMEND) が 11・13・19・26 のままだと、着いた 4 人・その段の装備で 1 戦 93〜99%・HP 減 8〜14% とゆるかった。
 * 道の敵の倍率 (monsterTierScale) で、着く Lv の 4 人・準備ありで 85〜90% にし、おすすめをその Lv にする。
 * 倍率は地方ごとに決まった値 (プレイヤーに合わせて変えない)。XP の合計は前と同じ (レベルの上がる速さを変えない)。
 * 顔ぶれは dev の道のふつうの敵 (Lv・比率・hp) をそのまま写したもの。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { BATTLE_TUNING, battleXpFor, monsterStrength, setMonsterOverrides, MONSTERS, type MonsterDef } from '../index.js';
import { TIER_RECOMMEND } from '../gear-ladder.js';
import { recruitTierLevel } from '../recruit-gacha.js';
import { TEST_MONSTERS } from './helpers/monster-fixture.js';

type Row = [id: string, tier: 3 | 4 | 5 | 6, level: number, hp: number, stats: MonsterDef['stats']];
const DEV_ROAD: Row[] = [
  ['kurogane-yadokari', 3, 9, 40, [96, 142, 32, 29, 10]], ['yodomi-wisp', 3, 9, 40, [96, 142, 32, 46, 10]], ['marsh-serpent', 3, 10, 37, [98, 104, 42, 27, 10]],
  ['moss-golem', 3, 9, 40, [112, 142, 19, 29, 8]], ['stone-golem', 3, 8, 54, [104, 188, 24, 32, 8]],
  ['yogiri-mimizuku', 4, 14, 38, [115, 159, 35, 49, 10]], ['doku-ibara', 4, 14, 38, [115, 159, 35, 30, 10]], ['river-serpent', 4, 13, 41, [134, 134, 52, 32, 10]],
  ['homura-tokage', 4, 14, 38, [133, 159, 20, 30, 10]], ['tetsu-golem', 4, 14, 46, [115, 192, 25, 30, 10]],
  ['night-raven', 5, 20, 49, [168, 144, 46, 43, 14]], ['blue-oni', 5, 21, 47, [146, 174, 33, 30, 12]], ['aka-oni', 5, 20, 49, [177, 182, 22, 31, 10]],
  ['mayoi-wisp', 5, 20, 49, [168, 144, 46, 46, 10]], ['hagane-mushi', 5, 20, 59, [153, 220, 26, 31, 10]],
  ['sky-dragon', 6, 27, 59, [182, 200, 34, 30, 10]], ['homura-ryu', 6, 27, 59, [210, 200, 22, 30, 10]], ['wadatsumi-ryu', 6, 27, 71, [182, 241, 26, 30, 10]],
  ['kuro-oni', 6, 27, 59, [201, 158, 46, 30, 10]],
];
const def = ([id, tier, level, hp, stats]: Row): MonsterDef => ({ id, name: id, species: 'slime', tier, level, hp, stats, drops: [], intro: 'て。' });
const lineup = () => [...TEST_MONSTERS.filter((m) => m.tier <= 2), ...DEV_ROAD.map(def)];
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;

describe('地方3〜6 を ふつうに着く Lv に合わせる (D-BALANCE-005)', () => {
  afterEach(() => setMonsterOverrides(TEST_MONSTERS));

  it('おすすめの Lv は、本編を歩いてふつうに着く Lv (18・21・25・28)。装備はその段のまま', () => {
    expect([3, 4, 5, 6].map((t) => TIER_RECOMMEND[t as 3 | 4 | 5 | 6])).toEqual([
      { grade: 3, level: 18 }, { grade: 4, level: 21 }, { grade: 5, level: 25 }, { grade: 6, level: 28 },
    ]);
  });

  it('ギルドの Lv (recruitTierLevel) はおすすめとは別 (14・18・22・17。tier3〜5 は本編で着く Lv。D-STORY-ROUTE-001)', () => {
    expect([3, 4, 5, 6].map((t) => recruitTierLevel(t))).toEqual([14, 18, 22, 17]);
  });

  it('道の敵の倍率は地方2〜6 にそれぞれ決まった値がある (HP 寄り: 戦いを長くして やくそう・回復役を効かせる)。地方1 は変えない', () => {
    expect(BATTLE_TUNING.monsterTierScale[1]).toEqual({ stat: 6.5, hp: 1.6 }); // D-BALANCE-003 のまま (最初の方の敵を強くしない)
    for (const t of [2, 3, 4, 5, 6]) {
      const s = BATTLE_TUNING.monsterTierScale[t];
      expect(s, `tier${t}`).toBeDefined();
      // D-SUPPORT-002: HP を 3〜5 倍にし、強さは下げて 1 戦 4〜5 ターンに (HP が強さの 3 倍以上)。
      expect(s!.hp, `tier${t} hp`).toBeGreaterThanOrEqual(s!.stat * 3);
    }
  });

  it('dev の道の敵: 強さの中央値は地方3〜6 で 1 段ずつ上がる (それぞれ 1.5 倍以上)', () => {
    setMonsterOverrides(lineup());
    const med = [3, 4, 5, 6].map((t) => median(MONSTERS.filter((m) => m.tier === t).map((m) => monsterStrength(m))));
    for (let i = 1; i < med.length; i++) expect(med[i]! / med[i - 1]!, `tier${i + 3} / tier${i + 2}`).toBeGreaterThanOrEqual(1.5);
  });

  it('dev の道の敵の XP の合計は、1 戦が長くなったぶん前より多い (D-SUPPORT-002: 前の 地方3 178・4 312・5 419・6 531 の 1.4・1.5・1.6・1.7 倍。本編を歩いて着く Lv を前と ±1 に)', () => {
    setMonsterOverrides(lineup());
    const sum = (t: number) => MONSTERS.filter((m) => m.tier === t).reduce((a, m) => a + battleXpFor(m.id), 0);
    for (const [t, before, mul] of [[3, 178, 1.4], [4, 312, 1.5], [5, 419, 1.6], [6, 531, 1.7]] as const) expect(Math.abs(sum(t) / (before * mul) - 1), `tier${t} ${sum(t)}`).toBeLessThanOrEqual(0.03);
  });
});
