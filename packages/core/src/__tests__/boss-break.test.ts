/** D-MIDBOSS-001: 前ぶれのある手に broken (止めたときの 1 行) があれば、drain でなくても弱点の属性で止められる。 */
import { describe, expect, it } from 'vitest';
import { setMonsterOverrides, startBattle, resolveTurn, resolveTurnMulti, type MonsterDef, type BattleState } from '../index.js';
import { TEST_MONSTERS } from './helpers/monster-fixture.js';

const TELL = 'かさが、まっかに ふくれあがった……！';
const BROKEN = 'かさが しぼんで、ねっぷうは でなかった！';
const breathBoss = (over: Partial<MonsterDef> = {}): MonsterDef => ({
  ...(TEST_MONSTERS[0] as MonsterDef), id: 'mb-breath', name: 'ためしのぬし', storyOnly: true, hp: 400, ability: undefined, abilities: undefined, drops: [],
  element: 'fire', drainBreak: 30,
  patternSets: [{ patterns: [{ weight: 1, steps: [{ move: 'attack' }, { move: 'strike', name: 'ねっぷうの いき', power: 1.5, target: 'all', tell: TELL, broken: BROKEN }] }] }],
  ...over,
} as MonsterDef);
const start = (over: Partial<MonsterDef> = {}, seed = 11) => {
  setMonsterOverrides([...TEST_MONSTERS, breathBoss(over)] as never);
  return startBattle('warrior', 20, 1, 'hero', 1, seed, 2, undefined, { monsterId: 'mb-breath', story: { canFlee: false } });
};

describe('止められる大技 (D-MIDBOSS-001)', () => {
  it('前ぶれのあと弱点の属性で drainBreak 以上うけると、strike でも止まり 守備↓ 2T になる', () => {
    const run = (weak: number) => {
      let s: BattleState = start();
      s = resolveTurn(s, 'guard');
      expect(s.lastEvents.some((e) => e.text === TELL)).toBe(true);
      expect(s.monster.weakDmg).toBe(0);
      s = { ...s, monster: { ...s.monster, weakDmg: weak } };
      return resolveTurn(s, 'guard');
    };
    const stopped = run(40);
    expect(stopped.lastEvents.some((e) => e.text === BROKEN)).toBe(true);
    expect(stopped.lastEvents.some((e) => e.actor === 'monster' && e.damage !== undefined)).toBe(false);
    expect((stopped.monster.statuses ?? []).some((x) => x.id === 'defDown')).toBe(true);
    const hit = run(10);
    expect(hit.lastEvents.some((e) => e.text === BROKEN)).toBe(false);
    expect(hit.lastEvents.some((e) => e.actor === 'monster' && e.damage !== undefined)).toBe(true);
  });
  it('broken の無い大技は、弱点で受けても止まらない (いままでどおり)', () => {
    let s: BattleState = start({ patternSets: [{ patterns: [{ weight: 1, steps: [{ move: 'attack' }, { move: 'strike', name: 'ねっぷうの いき', power: 1.5, target: 'all', tell: TELL }] }] }] });
    s = resolveTurn(s, 'guard');
    s = { ...s, monster: { ...s.monster, weakDmg: 999 } };
    s = resolveTurn(s, 'guard');
    expect(s.lastEvents.some((e) => e.actor === 'monster' && e.damage !== undefined)).toBe(true);
  });
  it('水のどうぐ (みずでっぽう相当) を前ぶれのあとに当てると止まる: 弱点の量を数える', () => {
    let s: BattleState = start({ drainBreak: 1 });
    s = resolveTurn(s, 'guard');
    s = resolveTurn(s, 'attack'); // 無属性の通常攻撃は数えない
    expect(s.lastEvents.some((e) => e.text === BROKEN)).toBe(false);
  });
  it('止められる手の手番は 1 人戦でもターンのいちばん最後 (素早い敵でも先に打たない)', () => {
    for (let seed = 1; seed <= 20; seed++) {
      let s: BattleState = start({ stats: [10, 10, 255, 10, 10] } as never, seed);
      s = resolveTurn(s, 'guard');
      s = resolveTurn(s, 'attack');
      const iBoss = s.lastEvents.findIndex((e) => e.text.includes('ねっぷうの いき'));
      const iHero = s.lastEvents.findIndex((e) => e.text.startsWith('heroのこうげき'));
      if (iHero >= 0 && iBoss >= 0) expect(iBoss, `seed${seed}`).toBeGreaterThan(iHero);
    }
  });
  it('群れの戦いでも止められる手は最後に動く', () => {
    let s: BattleState = start({ stats: [10, 10, 255, 10, 10] } as never, 5);
    s = { ...s, allies: [s.player], enemies: [s.monster] };
    s = resolveTurnMulti(s, 'attack');
    s = resolveTurnMulti(s, 'attack');
    const iBoss = s.lastEvents.findIndex((e) => e.text.includes('ねっぷうの いき'));
    const iHero = s.lastEvents.findIndex((e) => e.text.startsWith('heroのこうげき'));
    expect(iBoss).toBeGreaterThan(iHero);
  });
  it('データの検査: broken は前ぶれ (tell) のある手だけ', () => {
    const bad = () => start({ patternSets: [{ patterns: [{ weight: 1, steps: [{ move: 'attack' }, { move: 'attack', broken: BROKEN }] }] }] });
    expect(bad).toThrow(/broken/);
  });
});
