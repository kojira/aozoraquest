/**
 * tier ごとの敵の強さの段 (D-BALANCE-004)。
 * D-BALANCE-002 で tier2 の敵の Lv を上げたが tier3 はそのままで、戦闘での実際の強さ (monsterStrength) の中央値が
 * tier2 3886・tier3 3849 と並んでいた (ぬまの大蛇 ≒ かぜきりガラス)。敵の強さは tier ごとに決まった段で上がる (固定・プレイヤーに追従しない)。
 * 顔ぶれは dev の道のふつうの敵 (Lv・比率・hp) をそのまま写したもの。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { battleXpFor, monsterStrength, setMonsterOverrides, MONSTERS, type MonsterDef } from '../index.js';
import { TEST_MONSTERS } from './helpers/monster-fixture.js';

type Row = [id: string, tier: 2 | 3 | 4, level: number, hp: number, stats: MonsterDef['stats']];
const DEV_ROAD: Row[] = [
  // dev の道のふつうの敵 (2026-12 の値。D-T3ALLY-001 で写しなおした。めずらしい敵 spawnWeight < 1 は入れない)
  ['moss-slime', 2, 11, 10, [36, 139, 39, 34, 12]], ['will-o-wisp', 2, 14, 12, [32, 124, 35, 45, 12]], ['glow-shroom', 2, 11, 13, [36, 175, 28, 34, 12]],
  ['gale-raven', 2, 14, 18, [50, 124, 19, 30, 14]], ['kiri-mimizuku', 2, 14, 20, [52, 104, 57, 51, 12]], ['karami-zuta', 2, 14, 12, [36, 175, 28, 34, 12]],
  ['kurogane-yadokari', 3, 9, 40, [96, 142, 32, 29, 10]], ['yodomi-wisp', 3, 9, 40, [96, 142, 32, 46, 10]], ['marsh-serpent', 3, 10, 37, [98, 104, 42, 27, 10]],
  ['moss-golem', 3, 9, 40, [112, 142, 19, 29, 8]], ['stone-golem', 3, 8, 54, [104, 188, 24, 32, 8]],
  ['yogiri-mimizuku', 4, 14, 38, [115, 159, 35, 49, 10]], ['doku-ibara', 4, 14, 38, [115, 159, 35, 30, 10]], ['river-serpent', 4, 13, 41, [134, 134, 52, 32, 10]],
  ['homura-tokage', 4, 14, 38, [133, 159, 20, 30, 10]], ['tetsu-golem', 4, 14, 46, [115, 192, 25, 30, 10]],
];
const def = ([id, tier, level, hp, stats]: Row): MonsterDef => ({ id, name: id, species: 'slime', tier, level, hp, stats, drops: [], intro: 'て。' });
/** setMonsterOverrides の検査 (tier1・早い帯の数) を通すため、テストの tier1 はそのまま足す。 */
const lineup = () => [...TEST_MONSTERS.filter((m) => m.tier === 1), ...DEV_ROAD.map(def)];
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;
const strengthsOf = (tier: number) => MONSTERS.filter((m) => m.tier === tier).map((m) => monsterStrength(m));

describe('tier ごとの敵の強さの段 (D-BALANCE-004)', () => {
  afterEach(() => setMonsterOverrides(TEST_MONSTERS));

  it('dev の道の敵: 強さの中央値は tier2 < tier3 < tier4 で、それぞれ 1.5 倍以上の段がある', () => {
    setMonsterOverrides(lineup());
    const [t2, t3, t4] = [2, 3, 4].map((t) => median(strengthsOf(t)));
    expect(t3! / t2!).toBeGreaterThanOrEqual(1.5);
    expect(t4! / t3!).toBeGreaterThanOrEqual(1.5);
  });

  it('tier3 のいちばん弱い敵でも tier2 のいちばん強い敵より強い (tier の中の弱い・強いの差は残す)', () => {
    setMonsterOverrides(lineup());
    const t3 = strengthsOf(3);
    expect(Math.min(...t3)).toBeGreaterThan(Math.max(...strengthsOf(2)));
    expect(Math.max(...t3) / Math.min(...t3)).toBeGreaterThan(1.1);
  });

  it('tier3 の道の敵の XP の合計は 178 の 1.4 倍 (D-SUPPORT-002 で 1 戦を長くしたぶん。本編を歩いて着く Lv を前と ±1 に)', () => {
    setMonsterOverrides(lineup());
    const sum = MONSTERS.filter((m) => m.tier === 3).reduce((a, m) => a + battleXpFor(m.id), 0);
    expect(Math.abs(sum / (178 * 1.4) - 1)).toBeLessThanOrEqual(0.03);
  });
});
