/**
 * MP の少ない 補助の じゅもん (D-SUPPORT-001)。
 * 守備↑ (味方 1 人／みんな)・素早さ↑ (味方 1 人)・敵の素早さ↓・敵の攻撃↓ (1 体／みんな)。素早さは行動順にも効く。
 */
import { afterEach, describe, expect, it } from 'vitest';
import * as core from '../index.js';
import {
  BATTLE_TUNING, SKILLS, allyAutoAction, jobKit, playerCombatant, resolveTurn, resolveTurnMulti, setMonsterOverrides, skillMpCostOf, skillsForJob, startBattle,
  type Archetype, type BattleState, type Combatant, type MonsterDef,
} from '../index.js';
import { TEST_MONSTERS } from './helpers/monster-fixture.js';

const mate = (archetype: Archetype, level: number, name: string): Combatant => ({ ...playerCombatant(archetype, level, 1, name), job: { archetype, level } });
/** 補助の じゅもん (覚える職・Lv・とくぎ名・状態・対象)。 */
const TABLE: Array<[Archetype, number, string, string, string]> = [
  ['paladin', 6, '守りの光', 'defUp', 'oneAlly'],
  ['miko', 6, '守りの鈴', 'defUp', 'allAllies'],
  ['poet', 6, '追い風の韻', 'agiUp', 'oneAlly'],
  ['explorer', 7, '身軽の知恵', 'agiUp', 'oneAlly'],
  ['mage', 6, '鈍足術式', 'agiDown', 'enemy'],
  ['sage', 7, '足止めの術', 'agiDown', 'allEnemies'],
  ['seer', 5, '衰えの予言', 'atkDown', 'enemy'],
  ['bard', 6, 'しずめの歌', 'atkDown', 'allEnemies'],
];
const kitOf = (job: Archetype, name: string) => jobKit(job).find((k) => k.name === name);
const defOf = (job: Archetype, name: string) => SKILLS[kitOf(job, name)?.id ?? '']!;

afterEach(() => setMonsterOverrides(TEST_MONSTERS));

describe('補助の じゅもん を覚える (D-SUPPORT-001)', () => {
  it.each(TABLE)('%s は Lv%i で %s (%s・%s) を覚える', (job, lv, name, status, target) => {
    const k = kitOf(job, name);
    expect(k?.learnAt).toBe(lv);
    expect(skillsForJob(job, lv - 1).some((s) => s.name === name)).toBe(false);
    expect(skillsForJob(job, lv).some((s) => s.name === name)).toBe(true);
    const e = defOf(job, name).effects;
    expect(e).toEqual([expect.objectContaining({ kind: 'status', status, target, lasting: true })]); // D-SUPPORT-002: 戦いのおわりまで
  });

  it('どれも Lv10 までに覚え、補助役の 8 職に 1 つずつある', () => {
    expect(new Set(TABLE.map(([j]) => j)).size).toBe(8);
    for (const [job, , name] of TABLE) expect(kitOf(job, name)!.learnAt).toBeLessThanOrEqual(10);
  });

  it('MP は回復のとくぎより少ない (ふつうのとくぎの半分)', () => {
    const c = playerCombatant('paladin', 10, 1, 'x');
    for (const [job, , name] of TABLE) {
      const id = kitOf(job, name)!.id;
      expect(skillMpCostOf(c, id), name).toBeLessThan(skillMpCostOf(c, 'paladin-heal'));
      expect(skillMpCostOf(c, id), name).toBe(Math.round(BATTLE_TUNING.skillMpCost * 0.5));
    }
  });

  it('倍率はひかえめ: 守備↑・攻撃↓ ×0.7、素早さ↑ ×1.3、素早さ↓ ×0.7', () => {
    const mag = (job: Archetype, name: string) => (defOf(job, name).effects[0] as { magnitude?: number }).magnitude;
    expect(mag('miko', '守りの鈴')).toBe(0.7);
    expect(mag('bard', 'しずめの歌')).toBe(0.7);
    expect(mag('poet', '追い風の韻')).toBe(1.3);
    expect(mag('mage', '鈍足術式')).toBe(0.7);
  });

  it('skills.ts には足さない (support-spells.ts から SKILLS に登録する)', () => {
    expect(Object.keys(core.SUPPORT_SKILLS).length).toBe(8); // + うちけし (D-SUPPORT-002)
    for (const id of Object.keys(core.SUPPORT_SKILLS)) expect(SKILLS[id]).toBe(core.SUPPORT_SKILLS[id]);
  });
});

/** 主人公 + 仲間 2 人 vs 敵 2 体 (群れ)。 */
function group(hero: Archetype, lv = 10): BattleState {
  const base = startBattle(hero, lv, 1, 'ゆうしゃ', 2, 5, 0);
  const foe = { ...base.monster, hp: 500, maxHp: 500 };
  return { ...base, monster: foe, allies: [base.player, mate('warrior', lv, 'カイト'), mate('mage', lv, 'ソラ')], enemies: [foe, { ...foe, name: 'もう1体' }] };
}
const castBy = (s: BattleState, name: string, targetIndex = 0) => resolveTurnMulti(s, 'skill', 7, s.playerSkills.findIndex((k) => k.name === name), targetIndex);
const statusOf = (c: Combatant, id: string) => c.statuses?.find((x) => x.id === id);

describe('戦いで効く', () => {
  it('守りの鈴: 味方みんなに守備↑ (戦いのおわりまで)。かけなおしても倍率は強くならない', () => {
    let s = castBy(group('miko'), '守りの鈴');
    for (const a of s.allies!) expect(statusOf(a, 'defUp')).toMatchObject({ magnitude: 0.7, lasting: true });
    s = { ...s, player: { ...s.player, mp: 99 }, allies: s.allies!.map((a, i) => (i === 0 ? { ...a, mp: 99 } : a)) };
    s = castBy(resolveTurnMulti(s, 'guard', 7), '守りの鈴');
    for (const a of s.allies!) {
      expect(a.statuses!.filter((x) => x.id === 'defUp')).toHaveLength(1);
      expect(statusOf(a, 'defUp')).toMatchObject({ magnitude: 0.7, lasting: true });
    }
  });

  it('守りの光: 選んだ味方 1 人だけに守備↑', () => {
    const s = castBy(group('paladin'), '守りの光', 1);
    expect(statusOf(s.allies![1]!, 'defUp')).toBeDefined();
    expect(statusOf(s.allies![0]!, 'defUp')).toBeUndefined();
    expect(statusOf(s.allies![2]!, 'defUp')).toBeUndefined();
  });

  it('しずめの歌: 敵みんなに攻撃↓ / 衰えの予言: 選んだ敵 1 体に攻撃↓', () => {
    const all = castBy(group('bard'), 'しずめの歌');
    for (const e of all.enemies!) expect(statusOf(e, 'atkDown')).toMatchObject({ magnitude: 0.7 });
    const one = castBy(group('seer'), '衰えの予言', 1);
    expect(statusOf(one.enemies![1]!, 'atkDown')).toBeDefined();
    expect(statusOf(one.enemies![0]!, 'atkDown')).toBeUndefined();
  });

  it('1 対 1 でも使える (味方 1 人 = 自分、敵 1 体 = その敵)', () => {
    const s = startBattle('paladin', 10, 1, 'x', 1, 3, 0);
    const i = s.playerSkills.findIndex((k) => k.name === '守りの光');
    expect(statusOf(resolveTurn(s, 'skill', 1, i).player, 'defUp')).toBeDefined();
    const m = startBattle('mage', 10, 1, 'x', 1, 3, 0);
    const j = m.playerSkills.findIndex((k) => k.name === '鈍足術式');
    expect(statusOf(resolveTurn(m, 'skill', 1, j).monster, 'agiDown')).toBeDefined();
  });
});

describe('素早さの状態は行動順にも効く (D-SUPPORT-001)', () => {
  it('orderAgi: agiUp/agiDown の倍率を掛けた素早さ (状態が無ければ agi のまま)', () => {
    const c = playerCombatant('warrior', 10, 1, 'x');
    expect(core.orderAgi(c)).toBe(c.agi);
    expect(core.orderAgi({ ...c, statuses: [{ id: 'agiDown', turns: 2, magnitude: 0.5 }] })).toBeCloseTo(c.agi * 0.5);
    expect(core.orderAgi({ ...c, statuses: [{ id: 'agiUp', turns: 2 }] })).toBeCloseTo(c.agi * 1.5);
  });

  it('群れ: 素早い敵に 素早さ↓ をかけると、先に動く回数が減る', () => {
    const order = (slow: boolean) => {
      let first = 0;
      for (let seed = 1; seed <= 200; seed++) {
        const base = startBattle('warrior', 10, 1, 'ゆうしゃ', 2, seed, 0);
        const foe = { ...base.monster, agi: base.player.agi + 15, atk: 1, hp: 9999, maxHp: 9999, statuses: slow ? [{ id: 'agiDown' as const, turns: 3, magnitude: 0.5 }] : [] };
        const s = resolveTurnMulti({ ...base, monster: foe, allies: [base.player], enemies: [foe] }, 'attack');
        const i = s.lastEvents.findIndex((e) => e.actor === 'player'), j = s.lastEvents.findIndex((e) => e.actor === 'monster');
        if (j >= 0 && (i < 0 || j < i)) first++;
      }
      return first;
    };
    expect(order(true)).toBeLessThan(order(false) - 40);
  });

  it('1 対 1 も同じ', () => {
    let fast = 0, slowed = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const base = startBattle('warrior', 10, 1, 'ゆうしゃ', 2, seed, 0);
      const foe = { ...base.monster, agi: base.player.agi + 15, atk: 1, hp: 9999, maxHp: 9999 };
      const first = (m: Combatant) => { const s = resolveTurn({ ...base, monster: m }, 'attack'); return s.lastEvents[0]?.actor === 'monster'; };
      if (first(foe)) fast++;
      if (first({ ...foe, statuses: [{ id: 'agiDown', turns: 3, magnitude: 0.5 }] })) slowed++;
    }
    expect(slowed).toBeLessThan(fast - 40);
  });

  it('素早さ↓ の型のボスも、大技の 1 ターン前にかならず前ぶれを出す (前ぶれはターンのおわり。行動順によらない)', () => {
    const TELL = 'ためしの前ぶれ…';
    const def = { ...(TEST_MONSTERS[0] as MonsterDef), id: 'sp-boss', storyOnly: true, hp: 900, ability: undefined, abilities: undefined, drops: [],
      patternSets: [{ patterns: [{ weight: 1, steps: [{ move: 'attack' }, { move: 'smash', name: 'おおなぎ', power: 0.5, tell: TELL }] }] }] } as unknown as MonsterDef;
    setMonsterOverrides([...TEST_MONSTERS, def] as never);
    for (let seed = 1; seed <= 20; seed++) {
      const base = startBattle('mage', 20, 1, 'ゆうしゃ', 1, seed, 0, undefined, { monsterId: 'sp-boss', story: { canFlee: false } });
      let s: BattleState = { ...base, allies: [base.player], enemies: [base.monster] };
      s = castBy(s, '鈍足術式');
      expect(statusOf(s.enemies![0]!, 'agiDown')).toBeDefined();
      let told = s.lastEvents.some((e) => e.text === TELL);
      for (let t = 0; t < 6 && s.outcome === 'ongoing'; t++) {
        s = resolveTurnMulti(s, 'guard');
        if (s.lastEvents.some((e) => e.text.includes('おおなぎ!'))) expect(told).toBe(true);
        told = s.lastEvents.some((e) => e.text === TELL);
      }
    }
  });
});

describe('仲間の おまかせ は補助を考えて使う', () => {
  /** 仲間 (index 1) が job の戦い。enemies の HP と数・ターン・ストーリー戦を変えられる。 */
  function scene(job: Archetype, o: { foes?: number; hp?: number; turn?: number; story?: boolean; foeAgi?: number } = {}): BattleState {
    const base = startBattle('warrior', 20, 1, 'ゆうしゃ', 2, 5, 0);
    const foe = { ...base.monster, hp: o.hp ?? 2000, maxHp: o.hp ?? 2000, agi: o.foeAgi ?? 40 };
    const foes = Array.from({ length: o.foes ?? 1 }, (_, i) => ({ ...foe, name: `敵${i}` }));
    return { ...base, turn: o.turn ?? 1, monster: foes[0]!, allies: [base.player, mate(job, 20, '補助'), mate('warrior', 20, 'カイト')], enemies: foes, ...(o.story ? { story: { canFlee: false } } : {}) };
  }
  const pick = (s: BattleState) => { const a = allyAutoAction(s, 1); return a.command === 'skill' ? skillsForJob(s.allies![1]!.job!.archetype, 20)[a.skillIndex]?.name : a.command; };

  it('強い戦い (敵の HP が多い) で、まだ効いていない守備↑・攻撃↓ を先に使う', () => {
    expect(pick(scene('miko'))).toBe('守りの鈴');
    expect(pick(scene('bard'))).toBe('しずめの歌');
    expect(pick(scene('seer'))).toBe('衰えの予言');
  });

  it('もう効いていれば使わない・弱い敵には使わない', () => {
    const s = scene('bard');
    const done = { ...s, enemies: s.enemies!.map((e) => ({ ...e, statuses: [{ id: 'atkDown' as const, turns: 2, magnitude: 0.7 }] })) };
    expect(pick(done)).not.toBe('しずめの歌');
    expect(pick(scene('bard', { hp: 20 }))).not.toBe('しずめの歌');
  });

  it('素早さ↓ はボス・群れ (2 体以上) に、何ターンめでも まだ効いていなければ (D-SUPPORT-002)。1 体の弱い敵には使わない', () => {
    expect(pick(scene('sage', { story: true }))).toBe('足止めの術');
    expect(pick(scene('sage', { foes: 2, hp: 30 }))).toBe('足止めの術');
    expect(pick(scene('sage', { story: true, turn: 4 }))).toBe('足止めの術');
    expect(pick(scene('sage', { foes: 1, hp: 30 }))).not.toBe('足止めの術');
  });

  it('素早さ↓ は、かけても順番が変わらない相手 (もともと遅い・速すぎる) には使わない', () => {
    expect(pick(scene('sage', { story: true, foeAgi: 1 }))).not.toBe('足止めの術');
    expect(pick(scene('sage', { story: true, foeAgi: 400 }))).not.toBe('足止めの術');
  });
});
