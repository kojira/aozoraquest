/**
 * D-EARLY-003: tier1 の敵の会心は、受ける人の最大 HP の 35% で止める (BATTLE_TUNING.monsterCritCapRatio)。
 * 通しプレイで tier1 の会心 17〜26 (最大 HP 25〜60 の 1/2〜2/3) が 1 発で準備した人を倒していた。
 * tier2 以上の敵とプレイヤーの会心は変えない。群れは 2〜3 人の早い帯で少なめ (人数・帯で増える順は保つ)。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { BATTLE_TUNING, setMonsterOverrides, type MonsterDef, type TurnEvent } from '../index.js';
import { doAttack } from '../battle-attack.js';
import { makeCombatant, type Combatant } from '../battle-combatant.js';
import { TEST_MONSTERS } from './helpers/monster-fixture.js';

const mon = (id: string, tier: 1 | 2): MonsterDef => ({ id, name: id, species: 'slime', level: 1, tier, stats: [7, 5, 6, 2, 4], hp: 5, drops: [], intro: 'て。' });
const attacker = (id: string): Combatant => ({ ...makeCombatant(id, [60, 5, 5, 5, 5], 50, 0), monsterId: id });
const target = (): Combatant => ({ ...makeCombatant('hero', [5, 0, 0, 5, 0], 40, 0), maxHp: 40, hp: 40 });
/** 会心が必ず出る 1 撃 (乱数は 回避 0.99 = よけない → ゆらぎ 0 → 会心 0)。 */
const critHit = (id: string) => { const seq = [0.99, 0, 0]; let i = 0; const ev: TurnEvent[] = []; const d = target(); const r = doAttack(attacker(id), d, () => seq[i++] ?? 0, ev, 'monster'); return { r, d }; };

describe('tier1 の敵の会心の上限 (D-EARLY-003)', () => {
  afterEach(() => setMonsterOverrides(TEST_MONSTERS));

  it('tier1 の敵の会心は最大 HP の 35% (切り上げ) まで。tier2 の敵は上限なし', () => {
    setMonsterOverrides([mon('t1', 1), mon('a', 1), mon('b', 1), mon('t2', 2)]);
    expect(BATTLE_TUNING.monsterCritCapRatio[1]).toBe(0.35);
    const one = critHit('t1');
    expect(one.r.crit).toBe(true);
    expect(one.r.damage).toBe(Math.ceil(40 * 0.35));
    expect(one.d.hp).toBe(40 - 14);
    const two = critHit('t2');
    expect(two.r.crit).toBe(true);
    expect(two.r.damage).toBeGreaterThan(14);
  });

  it('早い帯の 2 人の群れは 1 人より少しだけ多い (b2 の 2 体 10%・b3 の 2 体以上 16%)', () => {
    const g = BATTLE_TUNING.groupChance;
    expect(g.b2![2]).toEqual([0.1, 0, 0, 0]);
    expect(g.b3![2]![0] + g.b3![2]![1]).toBeCloseTo(0.16);
  });
});
