/**
 * 補助の じゅもん は戦いのおわりまで続き、能力で消せる (D-SUPPORT-002)。
 * - 状態の lasting: ターンが減らない。ほかの とくぎ の状態は今のターン数のまま。
 * - 敵の かき消しの いき (味方の強化を消す)・みぶるい (自分たちの弱体を消す)。ボスの型の手 'cancel' も。
 * - 味方の うちけし (賢者 Lv10): 敵の強化を消し、ため を止める。
 * - 消えたら「〜の 守りの光が かき消された!」。
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  SKILLS, allyAutoAction, jobKit, playerCombatant, resolveTurnMulti, setMonsterOverrides, skillsForJob, startBattle, tickStatuses,
  type Archetype, type BattleState, type Combatant, type MonsterDef,
} from '../index.js';
import { TEST_MONSTERS } from './helpers/monster-fixture.js';

afterEach(() => setMonsterOverrides(TEST_MONSTERS));

const mate = (archetype: Archetype, level: number, name: string): Combatant => ({ ...playerCombatant(archetype, level, 1, name), job: { archetype, level } });
const statusOf = (c: Combatant, id: string) => c.statuses?.find((x) => x.id === id);
const texts = (s: BattleState) => s.lastEvents.map((e) => e.text);

/** 主人公 (hero) + 仲間 2 人 vs 敵 (def) 1〜2 体。敵の手は攻撃力 1 で痛くない。 */
function scene(hero: Archetype, def?: Partial<MonsterDef>, foes = 2, lv = 20): BattleState {
  const id = 'sup2-foe';
  setMonsterOverrides([...TEST_MONSTERS, { ...(TEST_MONSTERS[0] as MonsterDef), id, hp: 900, mp: 99, ability: undefined, abilities: undefined, drops: [], ...def } as MonsterDef] as never);
  const base = startBattle(hero, lv, 1, 'ゆうしゃ', 2, 5, 0, undefined, { monsterId: id });
  const foe = { ...base.monster, atk: 1, agi: 0, hp: 900, maxHp: 900, mp: 99, maxMp: 99 };
  const enemies = Array.from({ length: foes }, (_, i) => ({ ...foe, name: `敵${i}` }));
  return { ...base, monster: enemies[0]!, allies: [base.player, mate('warrior', lv, 'カイト'), mate('mage', lv, 'ソラ')], enemies };
}
const cast = (s: BattleState, name: string, targetIndex = 0) => resolveTurnMulti(s, 'skill', 7, s.playerSkills.findIndex((k) => k.name === name), targetIndex);

describe('戦いのおわりまで続く', () => {
  it('守りの鈴の守備↑ は 10 ターンたっても消えない', () => {
    let s = cast(scene('miko'), '守りの鈴');
    for (let t = 0; t < 10; t++) s = resolveTurnMulti(s, 'guard', 11 + t);
    for (const a of s.allies!) expect(statusOf(a, 'defUp')).toMatchObject({ lasting: true, magnitude: 0.7, source: '守りの鈴' });
  });

  it('付いた 1 行に「(ずっと)」などの補足を付けない (D-FINALE-FB-001)', () => {
    const s = cast(scene('miko'), '守りの鈴');
    expect(texts(s)).toContain('ゆうしゃの守備力があがった!');
  });

  it('しずめの歌の攻撃↓ も 10 ターン続く', () => {
    let s = cast(scene('bard'), 'しずめの歌');
    for (let t = 0; t < 10; t++) s = resolveTurnMulti(s, 'guard', 11 + t);
    for (const e of s.enemies!) expect(statusOf(e, 'atkDown')).toMatchObject({ lasting: true });
  });

  it('ほかの とくぎ の状態は今のターン数のまま減って消える (lasting でない状態)', () => {
    const c = { ...playerCombatant('warrior', 10, 1, 'x'), statuses: [{ id: 'atkUp' as const, turns: 2 }, { id: 'defUp' as const, turns: 1, lasting: true }] };
    for (let t = 0; t < 3; t++) tickStatuses(c, { rng: () => 0.5, events: [] });
    expect(c.statuses.map((s) => s.id)).toEqual(['defUp']);
  });

  it('かけなおしても 1 つのまま・倍率は強くならない', () => {
    let s = cast(scene('miko'), '守りの鈴');
    s = { ...s, player: { ...s.player, mp: 99 }, allies: s.allies!.map((a, i) => (i === 0 ? { ...a, mp: 99 } : a)) };
    s = cast(s, '守りの鈴');
    for (const a of s.allies!) expect(a.statuses!.filter((x) => x.id === 'defUp')).toEqual([expect.objectContaining({ magnitude: 0.7, lasting: true })]);
  });
});

describe('敵の 消す技', () => {
  const blow = { name: 'かき消しの いき', kind: 'buffs' as const }, shake = { name: 'みぶるい', kind: 'ailments' as const };

  it('かき消しの いき: 味方みんなの強化を消し、1 人ずつ「〜の 守りの鈴が かき消された!」', () => {
    let s = cast(scene('miko', { abilities: ['canceller'], cancels: [blow], abilityParams: { cancelChance: 1 } }, 1), '守りの鈴');
    // 唱えたターンに消されることもあるので、まだ付いているところから 1 ターンまわす
    s = { ...s, allies: s.allies!.map((a) => ({ ...a, statuses: [{ id: 'defUp' as const, turns: 1, lasting: true, magnitude: 0.7, source: '守りの鈴' }] })) };
    s = resolveTurnMulti(s, 'guard', 3);
    expect(texts(s)).toContain('敵0の かき消しの いき!');
    expect(texts(s)).toContain('ゆうしゃの 守りの鈴が かき消された!');
    for (const a of s.allies!) expect(statusOf(a, 'defUp')).toBeUndefined();
  });

  it('みぶるい: 自分たちの弱体を消す。消せるものが無ければ使わない', () => {
    const s0 = scene('warrior', { abilities: ['canceller'], cancels: [shake], abilityParams: { cancelChance: 1 } });
    const clean = resolveTurnMulti(s0, 'guard', 3);
    expect(texts(clean).some((t) => t.includes('みぶるい'))).toBe(false);
    const weak = { ...s0, enemies: s0.enemies!.map((e) => ({ ...e, statuses: [{ id: 'atkDown' as const, turns: 1, lasting: true, source: 'しずめの歌' }] })) };
    const s = resolveTurnMulti(weak, 'guard', 3);
    expect(texts(s)).toContain('敵0の しずめの歌が かき消された!');
    for (const e of s.enemies!) expect(statusOf(e, 'atkDown')).toBeUndefined();
  });

  it('ボスの型の手 cancel (前ぶれつき) でも消せる', () => {
    const TELL = 'おおきく いきを すいこんだ…';
    let s = scene('miko', { storyOnly: true, cancels: [blow], patternSets: [{ patterns: [{ weight: 1, steps: [{ move: 'attack' }, { move: 'cancel', index: 0, tell: TELL }] }] }] } as Partial<MonsterDef>, 1);
    s = cast(s, '守りの鈴');
    expect(texts(s)).toContain(TELL);
    s = resolveTurnMulti(s, 'guard', 9);
    expect(texts(s)).toContain('ゆうしゃの 守りの鈴が かき消された!');
  });

  it('能力 canceller には cancels が要る (データの検査)', () => {
    expect(() => setMonsterOverrides([...TEST_MONSTERS, { ...(TEST_MONSTERS[0] as MonsterDef), id: 'bad', abilities: ['canceller'] }] as never)).toThrow(/cancels/);
  });
});

describe('味方の うちけし (賢者 Lv10)', () => {
  it('賢者は Lv10 で うちけし を覚える。MP は ふつうのとくぎ の半分', () => {
    expect(jobKit('sage').find((k) => k.name === 'うちけし')?.learnAt).toBe(10);
    expect(skillsForJob('sage', 9).some((k) => k.name === 'うちけし')).toBe(false);
    expect(SKILLS['support-dispel-all']!.effects).toEqual([{ kind: 'cleanse', target: 'allEnemies' }]);
  });

  it('敵みんなの強化を消し、ため も止める', () => {
    const s0 = scene('sage');
    const buffed = { ...s0, enemies: s0.enemies!.map((e, i) => ({ ...e, charging: i === 1, statuses: [{ id: 'atkUp' as const, turns: 3 }] })) };
    const s = cast(buffed, 'うちけし');
    for (const e of s.enemies!) { expect(statusOf(e, 'atkUp')).toBeUndefined(); expect(e.charging).toBe(false); }
    expect(texts(s)).toContain('敵0の 攻撃力上昇が かき消された!');
    expect(texts(s)).toContain('敵1の ためた ちからが かき消された!');
  });

  it('味方の弱体は今までどおり浄化で消える (払串)', () => {
    const s0 = scene('miko', {}, 1, 30);
    const sick = { ...s0, allies: s0.allies!.map((a) => ({ ...a, statuses: [{ id: 'poison' as const, turns: 3 }] })) };
    const s = cast(sick, '払串');
    for (const a of s.allies!) expect(statusOf(a, 'poison')).toBeUndefined();
  });

  it('仲間の 賢者 は、敵に強化か ため があれば うちけし を使う', () => {
    const s0 = { ...scene('warrior'), allies: [scene('warrior').allies![0]!, mate('sage', 20, '賢者'), mate('warrior', 20, 'カイト')] };
    const pick = (s: BattleState) => { const a = allyAutoAction(s, 1); return a.command === 'skill' ? skillsForJob('sage', 20)[a.skillIndex]?.name : a.command; };
    expect(pick({ ...s0, enemies: s0.enemies!.map((e) => ({ ...e, statuses: [{ id: 'defUp' as const, turns: 3 }] })) })).toBe('うちけし');
    expect(pick({ ...s0, enemies: s0.enemies!.map((e) => ({ ...e, statuses: [{ id: 'agiDown' as const, turns: 1, lasting: true }] })) })).not.toBe('うちけし');
  });
});

describe('仲間の おまかせ: 補助は 1 戦に 1 回 (消されたら かけなおす)', () => {
  const pickOf = (s: BattleState, job: Archetype) => { const a = allyAutoAction(s, 1); return a.command === 'skill' ? skillsForJob(job, 20)[a.skillIndex]?.name : a.command; };
  function withMate(job: Archetype, foes: number, hp: number): BattleState {
    const s = scene('warrior', {}, foes);
    return { ...s, allies: [s.allies![0]!, mate(job, 20, '補助'), mate('warrior', 20, 'カイト')], enemies: s.enemies!.map((e) => ({ ...e, hp, maxHp: hp })) };
  }
  it('群れ (2 体) なら HP が少なくても 守りの鈴 を使う。効いていれば使わない・消されたら また使う', () => {
    const s = withMate('miko', 2, 30);
    expect(pickOf(s, 'miko')).toBe('守りの鈴');
    const on = { ...s, allies: s.allies!.map((a) => ({ ...a, statuses: [{ id: 'defUp' as const, turns: 1, lasting: true }] })) };
    expect(pickOf(on, 'miko')).not.toBe('守りの鈴');
    expect(pickOf({ ...on, allies: on.allies!.map((a) => ({ ...a, statuses: [] })) }, 'miko')).toBe('守りの鈴');
  });
  it('1 体の弱い敵には使わない', () => {
    expect(pickOf(withMate('miko', 1, 30), 'miko')).not.toBe('守りの鈴');
  });
});
