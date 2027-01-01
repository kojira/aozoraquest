/**
 * とくぎ封じと、強化・弱体をまとめて消す技 (D-FINALE-FB-001)。
 * 封じられた人は、自分・めいれい・おまかせのどれでも とくぎを使えず、MP も減らない。たたかう・どうぐは使える。
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  allyAutoAction, applyStatus, isSkillSealed, playerCombatant, resolveTurn, resolveTurnMulti, setMonsterOverrides, startBattle,
  type Archetype, type BattleState, type Combatant, type MonsterDef, type StatusInstance,
} from '../index.js';
import { TEST_MONSTERS } from './helpers/monster-fixture.js';

afterEach(() => setMonsterOverrides(TEST_MONSTERS));

const seal = (fresh = false): StatusInstance => ({ id: 'skillSeal', turns: 2, ...(fresh ? { fresh: true } : {}) });
const mate = (archetype: Archetype, name: string): Combatant => ({ ...playerCombatant(archetype, 20, 1, name), job: { archetype, level: 20 } });
const texts = (s: BattleState) => s.lastEvents.map((e) => e.text);
const order = (command: 'skill' | 'attack') => ({ command, skillIndex: 1, targetIndex: 0 });

function scene(def: Partial<MonsterDef> = {}): BattleState {
  const id = 'seal-foe';
  setMonsterOverrides([...TEST_MONSTERS, { ...(TEST_MONSTERS[0] as MonsterDef), id, hp: 900, mp: 99, ability: undefined, abilities: undefined, drops: [], ...def } as MonsterDef] as never);
  const base = startBattle('mage', 20, 1, 'ゆうしゃ', 2, 5, 0, undefined, { monsterId: id });
  const foe = { ...base.monster, atk: 1, agi: 0, hp: 900, maxHp: 900, mp: 99, maxMp: 99 };
  return { ...base, monster: foe, allies: [base.player, mate('mage', 'ソラ')], enemies: [foe] };
}
const withStatus = (s: BattleState, i: number, ...st: StatusInstance[]): BattleState => {
  const allies = s.allies!.map((a, j) => (j === i ? { ...a, statuses: st } : a));
  return { ...s, allies, player: allies[0]! };
};

describe('とくぎ封じ', () => {
  it('主人公: とくぎを選んでも出ず、MP が減らず、たたかう になる', () => {
    const s = withStatus(scene(), 0, seal());
    const n = resolveTurnMulti(s, 'skill', 7, 0);
    expect(texts(n)).toContain('ゆうしゃは とくぎを ふうじられている!');
    expect(n.player.mp).toBe(s.player.mp);
    expect(texts(n).some((t) => t.startsWith('ゆうしゃのこうげき!'))).toBe(true);
  });

  it('1 人の戦いでも同じ', () => {
    const { allies: _a, enemies: _e, ...solo } = scene();
    const s = { ...solo, player: { ...solo.player, statuses: [seal()] } } as BattleState;
    const n = resolveTurn(s, 'skill', 7, 0);
    expect(texts(n)).toContain('ゆうしゃは とくぎを ふうじられている!');
    expect(n.player.mp).toBe(s.player.mp);
  });

  it('めいれい の仲間も使えない', () => {
    const s = withStatus(scene(), 1, seal());
    const n = resolveTurnMulti(s, 'guard', 7, 0, 0, undefined, [undefined, order('skill')]);
    expect(texts(n)).toContain('ソラは とくぎを ふうじられている!');
    expect(n.allies![1]!.mp).toBe(s.allies![1]!.mp);
  });

  it('おまかせ の仲間は とくぎを選ばない (封じがなければ選ぶ)', () => {
    const s = scene();
    expect(allyAutoAction(s, 1, 7, 'gangan').command).toBe('skill');
    expect(allyAutoAction(withStatus(s, 1, seal()), 1, 7, 'gangan').command).not.toBe('skill');
  });

  it('かかったターンはまだ使え、つぎの 2 ターン使えず、そのあと戻る', () => {
    let s = withStatus(scene(), 0, seal(true));
    const sealed: boolean[] = [];
    for (let t = 0; t < 4; t++) { sealed.push(isSkillSealed(s.player)); s = resolveTurnMulti(s, 'guard', 20 + t); }
    expect(sealed).toEqual([false, true, true, false]);
  });
});

describe('とくぎ封じの重ねがけ', () => {
  it('封じられている間にもう一度かかっても、そのターンに とくぎは戻らない。長さはかけ直した分になる', () => {
    const s = withStatus(scene(), 1, seal());
    const c = s.allies![1]!;
    applyStatus(c, { id: 'skillSeal', turns: 3 });
    expect(isSkillSealed(c)).toBe(true);
    let left = 0;
    for (let n: BattleState = s; isSkillSealed(n.allies![1]!) && left < 9; left++) n = resolveTurnMulti(n, 'guard', 30 + left);
    expect(left).toBe(4); // かけ直したターン + 3 ターン
  });
});

describe('強化と弱体をまとめて消す技 (cancels の kind: both)', () => {
  const step = { move: 'cancel' as const, index: 0 };
  const def = { cancels: [{ name: 'テストの わざ', kind: 'both' as const }], patternSets: [{ patterns: [{ weight: 1, steps: [step, step] }] }] } as Partial<MonsterDef>;

  it('味方の強化と自分の弱体が消え、味方の弱体と自分の強化は残る', () => {
    const s0 = withStatus(scene(def), 1, { id: 'atkUp', turns: 9 }, { id: 'agiDown', turns: 9 });
    const foe = { ...s0.enemies![0]!, statuses: [{ id: 'defDown' as const, turns: 9 }, { id: 'thorns' as const, turns: 9 }] };
    const n = resolveTurnMulti({ ...s0, monster: foe, enemies: [foe] }, 'guard', 7);
    expect(n.allies![1]!.statuses!.map((x) => x.id)).toEqual(['agiDown']);
    expect(n.enemies![0]!.statuses!.map((x) => x.id)).toEqual(['thorns']);
  });
});
