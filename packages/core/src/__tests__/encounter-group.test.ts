/**
 * 群れ (D-PARTY-001 P4・D-PARTY-005)。敵は全員本来の強さ。数は遭遇の seed で決め、確率は BATTLE_TUNING.groupChance だけ。
 * - 場所の段 (tier1 の早い帯 b1〜b3 と t2〜) で群れの確率が決まる。先へ進むほど群れが大きい (D-BALANCE-003)
 * - ふたばのまわり (b1) は群れがまれで小さい。5 体は t3 以上だけ
 * - 人数が多いほど群れが大きい。最大 5 体
 * - 群れを使えるようになる前 (open=false) は常に 1 体
 * - fleer・レア (spawnWeight<1) は群れに入らない (主敵がそうなら 1 体、追加の敵にも出ない)
 * - 同じ seed なら同じ群れ
 */
import { afterEach, describe, expect, it } from 'vitest';
import { BATTLE_TUNING, encounterGroupSize, favoredMonsterFor, groupStepKey, setMonsterOverrides, startBattle, MONSTERS_BY_ID, type MonsterDef, type Tier } from '../index.js';
import { TEST_MONSTERS } from './helpers/monster-fixture.js';

const mon = (id: string, tier: 1 | 2 | 3, over: Partial<MonsterDef> = {}): MonsterDef => ({ id, name: id, species: 'slime', level: 1, tier, stats: [7, 5, 6, 2, 4], hp: 5, drops: [], intro: 'て。', ...over });
const MONS = [mon('a', 1), mon('b', 1), mon('c', 1), mon('d', 2), mon('e', 2), mon('f', 3), mon('g', 3),
  mon('runner', 2, { ability: 'fleer' }), mon('rare', 2, { spawnWeight: 0.5 }), mon('runner3', 3, { abilities: ['healer', 'fleer'] })];
const count = (tier: 1 | 2 | 3 | 4 | 5 | 6, open = true, main = 'a', partySize = 1, band = 0) => {
  const n = [0, 0, 0, 0, 0, 0];
  for (let seed = 0; seed < 4000; seed++) n[encounterGroupSize(tier, seed, MONSTERS_BY_ID[main]!, open, partySize, band)]! += 1;
  return n.map((x) => x / 4000);
};

describe('encounterGroupSize', () => {
  afterEach(() => setMonsterOverrides(TEST_MONSTERS));

  it('1 人: ふたば (b1) は 2 体が約 5%・3 体なし、こだま (b3) は 2・3 体、t2・t3 は表のとおり。t4 以上は t4 / t5 の表。4 体以上は 1 人には出ない', () => {
    setMonsterOverrides(MONS);
    expect(BATTLE_TUNING.groupChance.b1![1]).toEqual([0.05, 0, 0, 0]);
    const b1 = count(1, true, 'a', 1, 1);
    expect(b1[3]).toBe(0);
    expect(b1[2]).toBeGreaterThan(0.035); expect(b1[2]).toBeLessThan(0.065);
    const b3 = count(1, true, 'a', 1, 3);
    expect(b3[2]! + b3[3]!).toBeGreaterThan(b1[2]!);
    expect(b3[3]).toBeGreaterThan(0);
    const t2 = count(2, true, 'd');
    expect(t2[2]).toBeGreaterThan(0.13); expect(t2[2]).toBeLessThan(0.17);
    const t3 = count(3, true, 'f');
    expect(t3[3]).toBeGreaterThan(0.08); expect(t3[3]).toBeLessThan(0.12);
    expect(count(6, true, 'f')).toEqual(count(5, true, 'f'));
    for (const t of [1, 2, 3, 4, 5, 6] as const) { const n = count(t, true, t === 1 ? 'a' : 'f'); expect(n[4]! + n[5]!).toBe(0); }
  });

  it('先へ進むほど群れが大きい: 同じ人数なら b1 < b2 < b3 < t2 < t3 (敵の数の平均)。5 体は t3 以上だけ', () => {
    setMonsterOverrides(MONS);
    const mean = (n: number[]) => n.reduce((a, x, i) => a + x * i, 0);
    for (const p of [1, 2, 3, 4]) {
      const steps = [count(1, true, 'a', p, 1), count(1, true, 'a', p, 2), count(1, true, 'a', p, 3), count(2, true, 'f', p), count(3, true, 'f', p)];
      for (let i = 1; i < steps.length; i++) expect(mean(steps[i]!), `人数 ${p} 段 ${i}`).toBeGreaterThan(mean(steps[i - 1]!));
      for (const n of steps.slice(0, 4)) expect(n[5]).toBe(0);
    }
    expect(count(3, true, 'f', 4)[5]).toBeGreaterThan(0);
  });

  it('群れの段の名前: tier1 は帯 (帯なしは b1)、tier2 以上は表にある一番近い下の段', () => {
    expect([0, 1, 2, 3].map((b) => groupStepKey(1, b))).toEqual(['b1', 'b1', 'b2', 'b3']);
    expect([2, 3, 4, 5, 6, 8].map((t) => groupStepKey(t as Tier))).toEqual(['t2', 't3', 't4', 't5', 't5', 't5']);
  });

  it('人数が多いほど群れが大きい: 2 人はよく 2 体 (早い帯は少なめ。D-EARLY-003)、3〜4 人は 2〜4 体。最大 5 体', () => {
    setMonsterOverrides(MONS);
    const mean = (n: number[]) => n.reduce((a, x, i) => a + x * i, 0);
    for (const tier of [1, 2, 3, 4, 5, 6] as const) {
      const main = tier === 1 ? 'a' : 'f';
      const by = [1, 2, 3, 4].map((p) => count(tier, true, main, p, tier === 1 ? 3 : 0));
      for (let p = 1; p < 4; p++) expect(mean(by[p]!)).toBeGreaterThan(mean(by[p - 1]!));
      expect(by[1]![2]).toBeGreaterThan(tier === 1 ? 0.1 : 0.15);
      expect(by[1]![4]! + by[1]![5]!).toBe(0);
      expect(by[3]![2]! + by[3]![3]! + by[3]![4]!).toBeGreaterThan(0.35);
      for (const n of by) expect(n.reduce((a, x) => a + x, 0)).toBeCloseTo(1);
    }
    // 人数は 1〜4 に丸める (5 人以上は 4 人、0 以下は 1 人)
    expect(count(3, true, 'f', 9)).toEqual(count(3, true, 'f', 4));
    expect(count(3, true, 'f', 0)).toEqual(count(3, true, 'f', 1));
  });

  it('早い帯 (b1〜b3) では、人数が増えて「k 体以上」の確率が下がらない (t2 以上は D-PARTY-005 の値のまま)', () => {
    for (const key of ['b1', 'b2', 'b3']) {
      const step = BATTLE_TUNING.groupChance[key]!;
      const atLeast = (c: readonly number[], k: number) => c.slice(k - 2).reduce((a, x) => a + x, 0);
      for (let p = 2; p <= 4; p++) for (let k = 2; k <= 5; k++) expect(atLeast(step[p as 1 | 2 | 3 | 4], k), `${key} 人数 ${p} ${k} 体以上`).toBeGreaterThanOrEqual(atLeast(step[(p - 1) as 1 | 2 | 3 | 4], k));
    }
  });

  it('startBattle の group は人数で数を決め、5 体の戦闘を作れる。extraEnemies も 4 (計 5 体) まで', () => {
    setMonsterOverrides(MONS);
    let five = 0;
    for (let seed = 0; seed < 4000 && !five; seed++) {
      const s = startBattle('warrior', 8, 8, 'x', 3, seed, 0, undefined, { group: { partySize: 4 } });
      const n = s.enemies?.length ?? 1;
      expect(n).toBe(encounterGroupSize(3, seed, MONSTERS_BY_ID[s.monsterId]!, true, 4));
      if (n === 5) five++;
    }
    expect(five).toBe(1);
    expect(startBattle('warrior', 8, 8, 'x', 3, 1, 0, undefined, { monsterId: 'f', extraEnemies: 4 }).enemies).toHaveLength(5);
    expect(startBattle('warrior', 8, 8, 'x', 3, 1, 0, undefined, { monsterId: 'f', extraEnemies: 9 }).enemies).toHaveLength(5);
  });

  it('群れを使えるようになる前は常に 1 体', () => {
    setMonsterOverrides(MONS);
    expect(count(3, false, 'f', 4)).toEqual([0, 1, 0, 0, 0, 0]);
  });

  it('主敵が fleer・レアなら 1 体', () => {
    setMonsterOverrides(MONS);
    for (const id of ['runner', 'rare']) expect(count(2, true, id, 4)).toEqual([0, 1, 0, 0, 0, 0]);
    expect(count(3, true, 'runner3', 4)).toEqual([0, 1, 0, 0, 0, 0]);
  });

  it('同じ seed なら同じ群れ (数も顔ぶれも)。追加の敵に fleer・レアは出ない', () => {
    setMonsterOverrides(MONS);
    let groups = 0;
    for (let seed = 0; seed < 400; seed++) {
      const a = startBattle('warrior', 8, 8, 'x', 2, seed, 0, undefined, { group: { partySize: 3 } });
      const b = startBattle('warrior', 8, 8, 'x', 2, seed, 0, undefined, { group: { partySize: 3 } });
      expect((a.enemies ?? [a.monster]).map((e) => [e.monsterId, e.maxHp])).toEqual((b.enemies ?? [b.monster]).map((e) => [e.monsterId, e.maxHp]));
      const n = encounterGroupSize(2, seed, MONSTERS_BY_ID[a.monsterId]!, true, 3);
      expect(a.enemies?.length ?? 1).toBe(n);
      if (n > 1) groups++;
      for (const e of (a.enemies ?? []).slice(1)) expect(['runner', 'rare']).not.toContain(e.monsterId);
    }
    expect(groups).toBeGreaterThan(30);
  });

  it('地域の相性: 追加の敵も、主の敵・「よく出る敵」(favoredMonsterFor) と同じ敵が出やすい (プールのレアの逃げる敵より後ろでも)', () => {
    // tier2 のプール = [d, stray (レアの逃げる敵), e, h]。affinity 2 のよく出る敵は e。
    // 群れに入れられる敵にしぼると [d, e, h] になり、番号 2 は h になる (しぼる前の番号で決める)。
    setMonsterOverrides([mon('a', 1), mon('b', 1), mon('c', 1), mon('d', 2), mon('stray', 2, { ability: 'fleer', spawnWeight: 0.5 }), mon('e', 2), mon('h', 2)]);
    const favored = favoredMonsterFor(2, 2)!.id;
    expect(favored).toBe('e');
    const n: Record<string, number> = {};
    for (let seed = 0; seed < 2000; seed++) {
      const s = startBattle('warrior', 8, 8, 'x', 2, seed, 0, undefined, { group: { partySize: 4 }, affinity: 2 });
      for (const e of (s.enemies ?? []).slice(1)) n[e.monsterId!] = (n[e.monsterId!] ?? 0) + 1;
    }
    expect(n.stray ?? 0).toBe(0);
    expect(n[favored]!).toBeGreaterThan(n.d! * 2);
    expect(n[favored]!).toBeGreaterThan(n.h! * 2);
  });

  it('group を渡さなければ今のまま 1 体 (monsterId 固定・extraEnemies も今のまま)', () => {
    setMonsterOverrides(MONS);
    for (let seed = 0; seed < 200; seed++) expect(startBattle('warrior', 8, 8, 'x', 3, seed).enemies).toBeUndefined();
    expect(startBattle('warrior', 8, 8, 'x', 3, 1, 0, undefined, { monsterId: 'f', group: { partySize: 4 } }).enemies).toBeUndefined();
    expect(startBattle('warrior', 8, 8, 'x', 3, 1, 0, undefined, { monsterId: 'f', extraEnemies: 2 }).enemies).toHaveLength(3);
  });

  it('早い帯の 2 人の群れは 1 人より少しだけ多い (b2 の 2 体 10%・b3 の 2 体以上 16%。D-EARLY-003)', () => {
    const g = BATTLE_TUNING.groupChance;
    expect(g.b2![2]).toEqual([0.1, 0, 0, 0]);
    expect(g.b3![2]![0] + g.b3![2]![1]).toBeCloseTo(0.16);
  });
});
