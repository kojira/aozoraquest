/**
 * メタル (flatDef) を倒す道 (D-METAL-001)。
 * - メタルの HP はデータの値そのまま (道の tier の倍率もレベルの式も通さない)
 * - 確定ダメージの武器 (装備の fixedDamage): その武器の ふつうの攻撃は、会心でも 何に当てても かならずその値
 * - 九字切り (次の一撃が確定会心) を持つ仲間は、メタルが相手なら九字切りを使う
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  activeEquipment, activeItems, allyAutoAction, gearDeltaIfEquipped, gearDeltaParts, monsterCombatant, playerCombatant, setItemOverrides, setMonsterOverrides, skillsForJob, startBattle,
  type BattleState, type Combatant, type EquipmentDef, type MonsterDef, type TurnEvent,
} from '../index.js';
import { doAttack } from '../battle-attack.js';
import { TEST_MONSTERS } from './helpers/monster-fixture.js';

const metal = (tier: 2 | 6, level: number): MonsterDef => ({
  id: `metal-t${tier}`, name: 'はぐれ', species: 'metal-slime', tier, level, hp: 3, xp: 100, stats: [8, 24, 38, 6, 34],
  flatDef: 255, resistAllMagic: true, ability: 'fleer', spawnWeight: 0.06, drops: [], intro: 'きらり。',
});
const NEEDLE: EquipmentDef = { id: 'wp-needle', name: 'はりのつるぎ', slot: 'weapon', kind: 'common', grade: 2, bonus: { atk: 1 }, price: { power: 8, materials: 2 }, fixedDamage: 1 };

afterEach(() => { setMonsterOverrides(TEST_MONSTERS); setItemOverrides(null); });

describe('メタルの HP はデータの値そのまま (D-METAL-001)', () => {
  it('tier2 と tier6 のメタルの HP は どちらも データの 3 (道の tier の倍率をかけない)', () => {
    setMonsterOverrides([...TEST_MONSTERS, metal(2, 4), metal(6, 26)]);
    for (const m of [metal(2, 4), metal(6, 26)]) expect(monsterCombatant(m, 0, () => 0.5).maxHp, m.id).toBe(3);
  });
});

describe('確定ダメージの武器 (装備の fixedDamage。D-METAL-001)', () => {
  const withNeedle = () => setItemOverrides({ items: activeItems(), equipment: [...activeEquipment(), NEEDLE] });
  const hits = (attacker: Combatant, defender: Combatant, n = 200): number[] => {
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      const d = { ...defender, hp: defender.maxHp, statuses: [] };
      let x = i * 7919 + 1;
      const rng = () => ((x = (x * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
      const r = doAttack(attacker, d, rng, [] as TurnEvent[], 'player', attacker.weaponElement ? { element: attacker.weaponElement } : {});
      if (r.hit) out.push(r.damage);
    }
    return out;
  };

  it('はりのつるぎ の ふつうの攻撃は、メタルにも ふつうの敵にも かならず 1 (会心でも)', () => {
    withNeedle();
    setMonsterOverrides([...TEST_MONSTERS, metal(2, 4)]);
    const hero = playerCombatant('warrior', 30, 1, 'x', undefined, undefined, { weapon: { id: 'wp-needle', level: 0 } });
    expect(hero.weaponFixedDamage).toBe(1);
    const iron = monsterCombatant(metal(2, 4), 0, () => 0.5);
    const slime = monsterCombatant(TEST_MONSTERS.find((m) => m.id === 'moss-slime')!, 0, () => 0.5);
    for (const d of [iron, slime]) {
      const dealt = hits({ ...hero, statuses: [{ id: 'critCharge', turns: 1 }] }, d);
      expect(dealt.length).toBeGreaterThan(50);
      expect(new Set(dealt), d.name).toEqual(new Set([1]));
    }
  });

  it('装備の画面の差: はりのつるぎ に持ちかえると「こうげきは かならず 1 ダメージ」', () => {
    withNeedle();
    const d = gearDeltaIfEquipped('warrior', {}, 'weapon', { id: 'wp-needle', level: 0 });
    expect(gearDeltaParts(d).notes).toContain('こうげきは かならず 1 ダメージ');
  });

  it('仲間が はりのつるぎ を持っても 1 (仲間の装備は partyMemberGear → playerCombatant を通る)', () => {
    withNeedle();
    const mate = playerCombatant('ninja', 15, 1, 'なかま', undefined, undefined, { weapon: { id: 'wp-needle', level: 0 } });
    expect(mate.weaponFixedDamage).toBe(1);
  });
});

describe('九字切りを持つ仲間は、メタルが相手なら九字切りを使う (D-METAL-001)', () => {
  it('忍者 Lv15 の仲間: メタル 1 体なら 九字切り、ためた次の手番は たたかう', () => {
    setMonsterOverrides([...TEST_MONSTERS, metal(2, 4)]);
    const base = startBattle('warrior', 15, 1, 'ゆうしゃ', 2, 1, 0, undefined, { monsterId: 'metal-t2' });
    const ninja: Combatant = { ...playerCombatant('ninja', 15, 1, 'なかま'), job: { archetype: 'ninja', level: 15 } };
    const s: BattleState = { ...base, allies: [base.player, ninja], enemies: [base.monster] };
    const kuji = skillsForJob('ninja', 15).findIndex((k) => k.kind === 'ninja-kuji');
    expect(kuji).toBeGreaterThanOrEqual(0);
    expect(allyAutoAction(s, 1)).toMatchObject({ command: 'skill', skillIndex: kuji });
    const charged: BattleState = { ...s, allies: [base.player, { ...ninja, statuses: [{ id: 'critCharge', turns: 1 }] }] };
    expect(allyAutoAction(charged, 1).command).toBe('attack');
  });
});
