/** 同じ戦闘の中で敵が次の姿になる (D-FINALE-LENGTH-001)。 */
import { afterEach, describe, expect, it } from 'vitest';
import { resolveTurn, resolveTurnMulti, setMonsterOverrides, setStory, startBattle, validateStory, type BattleState, type MonsterDef, type StoryBattleDef } from '../index.js';
import { TEST_MONSTERS } from './helpers/monster-fixture.js';

const mon = (id: string, over: Partial<MonsterDef> = {}): MonsterDef => ({
  id, name: id, species: 'slime', level: 1, tier: 2, stats: [1, 1, 1, 1, 1], hp: 1, drops: [], intro: `${id}になった。`, storyOnly: true, ...over,
});
const field = { tier: 1 as const, storyOnly: false };
const MONS = [mon('a', field), mon('b', field), mon('c', field), mon('first'), mon('second', { hp: 500 }), mon('third')];
const start = (next?: string[]) => startBattle('warrior', 20, 20, 'たびびと', 1, 42, 3, undefined, { monsterId: 'first', tonics: 2, story: { canFlee: false, ...(next ? { next } : {}) } });
const party = (s: BattleState): BattleState => ({ ...s, allies: [s.player, { ...s.player, name: 'なかま', hp: 7 }, { ...s.player, name: 'たおれ', hp: 0 }], enemies: [s.monster] });
const until = (s: BattleState, done: (s: BattleState) => boolean, multi = false) => {
  for (let i = 0; i < 20 && !done(s); i++) s = multi ? resolveTurnMulti(s, 'attack') : resolveTurn(s, 'attack');
  return s;
};

describe('次の姿 (story.next)', () => {
  afterEach(() => { setStory(null); setMonsterOverrides(TEST_MONSTERS); });

  it('1 体戦: 倒しても決着せず、次の敵が満タンで出る。MP とどうぐは持ちこし', () => {
    setMonsterOverrides(MONS);
    const s0 = start(['second']);
    s0.player.mp = 3;
    const s = until(s0, (x) => x.monsterId === 'second');
    expect(s.outcome).toBe('ongoing');
    expect(s.monster.hp).toBe(s.monster.maxHp);
    expect(s.monster.maxHp).toBeGreaterThan(100);
    expect([s.player.mp, s.herbs, s.tonics]).toEqual([3, 3, 2]);
    expect(s.story).toEqual({ canFlee: false });
    const at = s.lastEvents.findIndex((e) => e.nextPhase);
    expect(s.lastEvents[at]!.text).toBe('secondになった。');
    expect(s.lastEvents[at - 1]!.hp!.monsters).toEqual([0]);
    expect(s.lastEvents[at]!.hp!.monsters).toEqual([s.monster.maxHp]);
  });

  it('変身の文があれば、静まる → 前ぶれ → 変わる → 変わった後 の順に出て、変わる行から次の姿の HP になる', () => {
    setMonsterOverrides(MONS.map((m) => (m.id === 'second' ? { ...m, transformLines: ['しん', 'ゆれ', 'ひび', 'かわる', 'かわった'] } : m)));
    const s = until(start(['second']), (x) => x.monsterId === 'second');
    const ev = s.lastEvents.slice(-5);
    expect(ev.map((e) => [e.text, e.transform, !!e.nextPhase, e.hp!.monsters[0]! > 0])).toEqual([
      ['しん', 'quiet', false, false], ['ゆれ', 'rise', false, false], ['ひび', 'rise', false, false], ['かわる', 'change', true, true], ['かわった', 'done', false, true],
    ]);
    expect(() => setMonsterOverrides([...MONS, mon('bad', { transformLines: ['a', 'b'] })])).toThrow(/transformLines/);
  });

  it('仲間がいる戦闘: 減った HP も倒れた仲間もそのまま続く', () => {
    setMonsterOverrides(MONS);
    const s = until(party(start(['second'])), (x) => x.monsterId === 'second', true);
    expect(s.outcome).toBe('ongoing');
    expect(s.enemies!.map((e) => e.monsterId)).toEqual(['second']);
    expect(s.allies![1]!.hp).toBeLessThanOrEqual(7);
    expect(s.allies![2]!.hp).toBe(0);
    expect(resolveTurnMulti(s, 'attack').enemies![0]!.hp).toBeLessThan(s.monster.maxHp);
  });

  it('最後の姿を倒したときだけ win', () => {
    setMonsterOverrides(MONS);
    const s = until(start(['third', 'b']), (x) => x.outcome !== 'ongoing');
    expect(s.outcome).toBe('win');
    expect(s.monsterId).toBe('b');
  });

  it('検証: 無い敵・空・多すぎ・群れ・台本負けは保存できない', () => {
    setMonsterOverrides(MONS);
    const ok: StoryBattleDef = { id: 'b-x', monsterId: 'first', count: 1, winFlag: 'w', canFlee: false, next: ['second'] };
    const check = (over: Partial<StoryBattleDef>) => () => validateStory({ placedItems: [], battles: [{ ...ok, ...over }], fieldMonsters: [] } as never);
    expect(check({})).not.toThrow();
    for (const bad of [{ next: ['none'] }, { next: [] }, { next: ['b', 'b', 'b', 'b'] }, { count: 2 }, { scripted: true, loseFlag: 'l' }]) expect(check(bad)).toThrow(/次の姿/);
  });
});
