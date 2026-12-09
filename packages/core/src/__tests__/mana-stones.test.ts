/**
 * 属性の魔石 (D-MATERIAL-001)。プレイヤーに見えるきまり: 勝つと敵の属性の魔石をときどきもらえる (ボスは必ず。#1069)・強い敵ほど多い・
 * 店の値札は町の魔石 (属性つきの品は 3 分の 1 がその属性)・ひきとりは 15 個でパワー 1・負けると魔石は 2 個ずつなくす。
 * ここでは既存の公開 API (rollDrops / rollDefeatLoss / townShopStock / SALE_TUNING / ITEMS) だけで確かめる。
 */
import { afterEach, describe, expect, it } from 'vitest';
import * as core from '../index.js';
import { TEST_MONSTERS } from './helpers/monster-fixture.js';

const { rollDrops, rollDefeatLoss, ITEMS, SALE_TUNING, salePowerFor, isSellableMaterial, setMonsterOverrides, setShopOverrides, townShopStock, worldOverlay, rollSearch } = core;

const count = (list: readonly string[], id: string) => list.filter((x) => x === id).length;

afterEach(() => {
  setMonsterOverrides(TEST_MONSTERS);
  setShopOverrides(null);
});

describe('勝ったときの魔石 (#1069 落とすのは確率)', () => {
  const BOSS = { ...TEST_MONSTERS.find((m) => m.id === 'sky-dragon')!, id: 'boss-x', storyOnly: true, level: 30, patternSets: [{ patterns: [{ weight: 1, steps: [{ move: 'attack' as const }, { move: 'attack' as const }] }] }] };
  /** seed 0..n-1 で、魔石を落とした回数と、落としたときの数。 */
  const tally = (id: string, stone: string, luk: number, n = 2000, bonus = 0) => {
    let hits = 0; const sizes = new Set<number>();
    for (let seed = 0; seed < n; seed++) { const k = count(rollDrops(id, luk, seed, bonus), stone); if (k > 0) { hits++; sizes.add(k); } }
    return { rate: hits / n, sizes: [...sizes] };
  };

  it('ふつうの敵は、いつも落とすわけではない (うん 0 で STONE_RULES.dropChance くらい)', () => {
    const r = tally('sky-slime', 'stone-water', 0);
    expect(core.STONE_RULES.dropChance).toBeGreaterThanOrEqual(0.35);
    expect(core.STONE_RULES.dropChance).toBeLessThanOrEqual(0.45);
    expect(r.rate).toBeGreaterThan(core.STONE_RULES.dropChance - 0.04);
    expect(r.rate).toBeLessThan(core.STONE_RULES.dropChance + 0.04);
  });

  it('落としたときは、自分の属性の魔石を「1 + 想定Lv÷10」個 (めずらしい敵は 3 倍)。属性の無い敵は空の魔石', () => {
    expect(tally('sky-slime', 'stone-water', 0).sizes).toEqual([1]);
    expect(tally('cave-bat', 'stone-wind', 0).sizes).toEqual([1]);
    expect(tally('marsh-serpent', 'stone-water', 0).sizes).toEqual([2]); // Lv10
    expect(tally('sky-dragon', 'stone-void', 0).sizes).toEqual([3]); // Lv27
    expect(tally('red-slime', 'stone-fire', 0).sizes).toEqual([3]); // Lv2・めずらしい
    expect(tally('stray-slime', 'stone-void', 0).sizes).toEqual([3]); // Lv4・めずらしい・属性なし→空
  });

  it('ボスは必ず落とす (+2 個)', () => {
    setMonsterOverrides([...TEST_MONSTERS, BOSS]);
    expect(tally('boss-x', 'stone-void', 0, 200)).toEqual({ rate: 1, sizes: [6] }); // 1 + 3 + 2
  });

  it('データの stones (整数) があれば、落としたときの数はそれ', () => {
    setMonsterOverrides(TEST_MONSTERS.map((m) => (m.id === 'sky-slime' ? { ...m, stones: 4 } : m)));
    expect(tally('sky-slime', 'stone-water', 0).sizes).toEqual([4]);
  });

  it('うんと巫女の直感で、落とす確率が上がる (ほかのドロップと同じ式・上限 0.95)', () => {
    const at = (luk: number, bonus = 0) => tally('sky-slime', 'stone-water', luk, 2000, bonus).rate;
    expect(at(60)).toBeGreaterThan(at(0) + 0.1);
    expect(at(0, 0.1)).toBeGreaterThan(at(0) + 0.05);
    expect(core.stoneDropChance(TEST_MONSTERS[0]!, 60, 0.1)).toBeCloseTo(core.dropChance(core.STONE_RULES.dropChance, 60, 0.1));
    expect(at(400)).toBeLessThan(0.97);
  });

  it('旧素材 (スライムのしずく など) はもう落とさない。やくそうなど消耗品はそのまま確率で落とす', () => {
    const seen = new Set<string>();
    for (let seed = 0; seed < 300; seed++) for (const id of rollDrops('sky-slime', 30, seed)) seen.add(id);
    expect(seen.has('slime-drop')).toBe(false);
    expect(seen.has('herb')).toBe(true);
  });

  it('魔石 5 種は、どうぐのデータに無くても名前がある', () => {
    core.setItemOverrides({ items: [{ id: 'herb', name: 'やくそう' }], equipment: [...core.activeEquipment()] });
    try {
      expect(ITEMS['stone-fire']?.name).toBe('火の魔石');
      expect(ITEMS['stone-void']?.name).toBe('空の魔石');
    } finally {
      core.setItemOverrides(null);
    }
  });
});

describe('ひきとり・負けたとき', () => {
  it('魔石 15 個でパワー 1。旧素材はひきとらない', () => {
    expect(SALE_TUNING.materialsPerPower).toBe(15);
    expect(salePowerFor(14)).toBe(0);
    expect(salePowerFor(30)).toBe(2);
    expect(isSellableMaterial('stone-earth')).toBe(true);
    expect(isSellableMaterial('slime-drop')).toBe(false);
  });

  it('負けたとき、魔石は 1 回で 2 個なくす (いちばん多くて 6 個)', () => {
    expect(core.STONE_RULES.lossStonesPerPick).toBe(2);
    for (let seed = 0; seed < 200; seed++) {
      const lost = rollDefeatLoss({ 'stone-water': 40 }, 0, seed);
      expect(lost.length % 2).toBe(0);
      expect(lost.length).toBeGreaterThanOrEqual(2);
      expect(lost.length).toBeLessThanOrEqual(6);
    }
    expect(rollDefeatLoss({ 'stone-water': 1 }, 0, 1)).toEqual(['stone-water']); // 手持ちより多くはなくさない
  });

  it('しらべるで見つかる地方の素材は、その tier の敵の魔石', () => {
    const found = new Set<string>();
    for (let seed = 0; seed < 600; seed++) { const r = rollSearch(seed, 80, 1); if (r) found.add(r); }
    expect([...found].filter((id) => id.startsWith('stone-')).sort()).toEqual(['stone-earth', 'stone-fire', 'stone-water', 'stone-wind']);
    expect(found.has('slime-drop')).toBe(false);
  });
});

describe('町の魔石 (店の値札)', () => {
  it('店のデータのテーマがあれば、値札はその属性の魔石', () => {
    const t = worldOverlay().towns[0]!;
    setShopOverrides([{ x: t.x, y: t.y, theme: 'fire' }]);
    expect(townShopStock(t, 0).materialId).toBe('stone-fire');
  });

  it('テーマが無い町も、魔石で払う (旧素材を求めない)', () => {
    worldOverlay().towns.forEach((t, i) => expect(townShopStock(t, i).materialId).toMatch(/^stone-(earth|water|fire|wind|void)$/));
  });
});
