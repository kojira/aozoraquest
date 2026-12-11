/**
 * tier1 の早い帯 (D-BALANCE-003)。オーナー: 「こだまの杜まで行っても全然強さが変わってない」「バリエーションはそこそこあるのに強さがほぼおなじ」
 * 「こだまの杜付近のモンスターのバリエーション多すぎてクエストで必要なほらあなこうもりが全然出てこない」。
 * - 本編の道の tier1 の地方は ふたば (帯 1) < ほむら (帯 2) < こだま (帯 3)。表に無い tier1 の地方は危険度。tier2 以上は 0
 * - 敵は `bands` で出る帯を決める。帯ごとに 3〜5 種 (+ めずらしい敵)。帯に 3 体そろわないデータは読み込めない
 * - tier1 の敵は下駄が小さく、敵ごとの比率と想定 Lv がそのまま強さに出る (弱い敵は 1〜2 発、強い敵は 4 発以上)
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  BATTLE_TUNING, REGION_BANDS, MonsterDataError, bandForRegion, favoredMonsterFor, monsterCombatant, playerCombatant, randomPool,
  setMonsterOverrides, summonMonster, tierForRegion, type MonsterDef,
} from '../index.js';
import { TEST_MONSTERS } from './helpers/monster-fixture.js';

const mon = (id: string, over: Partial<MonsterDef> = {}): MonsterDef => ({ id, name: id, species: 'slime', level: 1, tier: 1, stats: [7, 7, 7, 6, 10], hp: 6, drops: [], intro: 'て。', ...over });
const BANDED = [
  mon('b1-a', { bands: [1] }), mon('b1-b', { bands: [1] }), mon('b12', { bands: [1, 2] }),
  mon('b2-a', { bands: [2] }), mon('b2-b', { bands: [2] }),
  mon('b3-a', { bands: [3] }), mon('b3-b', { bands: [3] }), mon('b23', { bands: [2, 3] }),
  mon('any'), mon('t2-a', { tier: 2 }), mon('t2-b', { tier: 2 }), mon('t2-c', { tier: 2 }),
];

describe('tier1 の早い帯', () => {
  afterEach(() => setMonsterOverrides(TEST_MONSTERS));

  it('本編の道の地方: ふたば 1・ほむら 2・こだまとその先の村 3。tier2 以上は表にある入口・かすみ・たかねだけ (D-T2ENTRY-001・D-T2HUB-001・D-T2MID-001)、ほかは 0', () => {
    expect(bandForRegion(17)).toBe(1); // ふたば
    expect(bandForRegion(25)).toBe(1); // とんぼの原
    expect(bandForRegion(26)).toBe(2); // ほむら
    for (const r of [34, 33, 41, 49]) expect(bandForRegion(r), `r${r}`).toBe(3);
    for (let r = 0; r < 64; r++) {
      const b = bandForRegion(r);
      if (tierForRegion(r) === 1) expect([1, 2, 3]).toContain(b);
      else expect(b, `r${r}`).toBe(REGION_BANDS[r] ?? 0);
    }
    for (const r of Object.keys(REGION_BANDS).map(Number)) if (tierForRegion(r) !== 1) expect([50, 42, 43, 37]).toContain(r);
  });

  it('帯のプールはその帯に出る敵だけ (bands なしはどの帯にも)。帯 0 は tier の全員', () => {
    setMonsterOverrides(BANDED);
    const ids = (b: number) => randomPool(1, b).map((m) => m.id).sort();
    expect(ids(1)).toEqual(['any', 'b1-a', 'b1-b', 'b12']);
    expect(ids(2)).toEqual(['any', 'b12', 'b2-a', 'b2-b', 'b23']);
    expect(ids(3)).toEqual(['any', 'b23', 'b3-a', 'b3-b']);
    expect(ids(0)).toHaveLength(9);
    for (let seed = 0; seed < 300; seed++) expect(ids(3)).toContain(summonMonster(1, 1, seed, 1, seed, 0, undefined, undefined, 3).def.id);
    expect(ids(2)).toContain(favoredMonsterFor(1, 7, 2)!.id);
  });

  it('帯に出るふつうの敵が 3 体未満のデータは読み込めない。bands は 1〜3 (tier2 の敵も持てる。D-T2ENTRY-001)', () => {
    expect(() => setMonsterOverrides([mon('a', { bands: [1] }), mon('b', { bands: [1] }), mon('c', { bands: [1] }), mon('d', { bands: [2] })])).toThrow(MonsterDataError);
    expect(() => setMonsterOverrides([...BANDED, mon('x', { tier: 2, bands: [1] })])).not.toThrow(); // tier2 の帯なし 3 体 + 帯 1 の x: どの帯も 3 体以上
    expect(() => setMonsterOverrides([...BANDED.filter((m) => m.id !== 't2-c'), mon('x', { tier: 2, bands: [1] })])).toThrow(/tier2 の帯 2/);
    expect(() => setMonsterOverrides([...BANDED, mon('x', { bands: [4] })])).toThrow(/bands は/);
    expect(() => setMonsterOverrides([...BANDED, mon('x', { bands: [2, 2] })])).toThrow(/重複/);
  });

  it('tier1 の敵の強さは敵ごとに違う: 想定 Lv と比率が強さに出る (下駄でそろわない)', () => {
    expect(BATTLE_TUNING.monsterStatFloor[1]).toBe(3);
    expect(BATTLE_TUNING.monsterTierScale[1]).toEqual({ stat: 6.5, hp: 1.6 });
    // 同じ比率でも、想定 Lv 1 と 15 では atk も HP も倍以上ちがう (以前は下駄 10 で 11 と 13)
    const weak = monsterCombatant(mon('w', { level: 1, stats: [8, 8, 7, 6, 10], hp: 9 }), 0, () => 0.5);
    const strong = monsterCombatant(mon('s', { level: 15, stats: [12, 8, 26, 6, 12], hp: 11 }), 0, () => 0.5);
    expect(strong.atk).toBeGreaterThan(weak.atk * 2.5);
    expect(strong.maxHp).toBeGreaterThan(weak.maxHp * 2.5);
    // Lv9・grade1 の戦士に: 弱い敵は 1 発で倒れてかすり傷、強い敵は 2 発以上かかり 1 発で HP の 1 割以上けずる
    const p = playerCombatant('warrior', 9, 9, 'p', undefined, ['wp-club', 'ar-leather']);
    const hit = (a: { atk: number }, d: { def: number }) => Math.max(a.atk * BATTLE_TUNING.scratchRatio, a.atk * BATTLE_TUNING.atkCoef - d.def * BATTLE_TUNING.defCoef);
    expect(Math.ceil(weak.maxHp / hit(p, weak))).toBe(1);
    expect(hit(weak, p) / p.maxHp).toBeLessThan(0.06);
    expect(Math.ceil(strong.maxHp / hit(p, strong))).toBeGreaterThanOrEqual(2);
    expect(hit(strong, p) / p.maxHp).toBeGreaterThan(0.1);
  });

  it('ストーリー専用の敵と tier2 以上は tier1 の倍率を受けない', () => {
    const boss = mon('boss', { storyOnly: true, level: 6, stats: [30, 35, 6, 22, 12], hp: 110 });
    const t2 = mon('t2', { tier: 2, level: 6, stats: [30, 35, 6, 22, 12], hp: 110 });
    const t1 = mon('t1', { level: 6, stats: [30, 35, 6, 22, 12], hp: 110 });
    const a = (d: MonsterDef) => monsterCombatant(d, 0, () => 0.5);
    expect(a(t1).atk).toBeGreaterThan(a(boss).atk * 2);
    expect(a(t2).atk).toBeLessThan(a(t1).atk); // tier2 の HP は自分の倍率 (D-SUPPORT-002 で 3.5 倍) なので、強さで見る
  });
});
