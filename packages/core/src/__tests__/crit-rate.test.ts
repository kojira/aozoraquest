/**
 * D-EARLY-004: 会心の率はドラクエくらい (ふつうの人で 1/64 ≒ 1.6% から)。
 * 敵は ふつうの攻撃で会心を出さない (会心を出す敵は、データの パッシブ critChance を持つ敵だけ。次の PR)。
 * 会心のダメージは HP で止めない (D-EARLY-003 の「最大 HP の 35% まで」はやめた)。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { BATTLE_TUNING, setMonsterOverrides, type MonsterDef, type TurnEvent } from '../index.js';
import { doAttack } from '../battle-attack.js';
import { makeCombatant, type Combatant } from '../battle-combatant.js';
import { TEST_MONSTERS } from './helpers/monster-fixture.js';

const mon = (id: string, tier: 1 | 2): MonsterDef => ({ id, name: id, species: 'slime', level: 1, tier, stats: [7, 5, 6, 2, 4], hp: 5, drops: [], intro: 'て。' });
const fighter = (id: string, luk: number, monsterId?: string): Combatant => ({ ...makeCombatant(id, [60, 5, 5, 5, luk], 50, 0), ...(monsterId ? { monsterId } : {}) });
const target = (): Combatant => ({ ...makeCombatant('hero', [5, 0, 0, 5, 0], 40, 0), maxHp: 40, hp: 40 });
/** 1 撃 (乱数は 回避 0.99 = よけない → ゆらぎ 0 → 会心の判定に r)。 */
const hit = (a: Combatant, actor: 'player' | 'monster', r: number) => { const seq = [0.99, 0, r]; let i = 0; const ev: TurnEvent[] = []; return doAttack(a, target(), () => seq[i++] ?? 0, ev, actor); };

describe('会心の率 (D-EARLY-004)', () => {
  afterEach(() => setMonsterOverrides(TEST_MONSTERS));

  it('式は 1/64 + うん × 0.00035 (うん 0 で 1.6%、うん 177 で 7.8%)', () => {
    expect(BATTLE_TUNING.critBase).toBe(1 / 64);
    expect(BATTLE_TUNING.critLukScale).toBe(0.00035);
    expect('monsterCritCapRatio' in BATTLE_TUNING).toBe(false);
  });

  it('プレイヤーは式どおりに会心を出す (うん 20 なら 2.3% の手前で会心、すぐ上で出ない)', () => {
    const p = BATTLE_TUNING.critBase + 20 * BATTLE_TUNING.critLukScale;
    expect(hit(fighter('p', 20), 'player', p - 0.0001).crit).toBe(true);
    expect(hit(fighter('p', 20), 'player', p + 0.0001).crit).toBe(false);
  });

  it('敵の会心はふつうの判定では出ず、出ても HP で止めない', () => {
    setMonsterOverrides([mon('t1', 1), mon('a', 1), mon('b', 1), mon('t2', 2)]);
    const r = hit(fighter('t1', 60, 't1'), 'monster', 0);
    expect(r.crit).toBe(false);
    // 会心のないふつうの 1 撃は 40 の 35% (14) を超える = HP の上限は無い
    expect(r.damage).toBeGreaterThan(14);
  });
});
