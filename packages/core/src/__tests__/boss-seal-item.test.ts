/** D-BOSSITEM-001: だいじなもの を使うと、反応する敵の sealable の手が 戦いの最後まで止まる。 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { activeEquipment, activeItems, resolveTurn, resolveTurnMulti, setItemOverrides, setMonsterOverrides, startBattle, type BattleState, type ItemDefData, type MonsterDef } from '../index.js';
import { materialsAfterBattleUse } from '../battle-items.js';
import { TEST_MONSTERS } from './helpers/monster-fixture.js';

const ORB: ItemDefData = { id: 'test-orb', name: 'ためしのたま', key: true, battle: { effects: [] } };
const TELL = 'ぬしが、すなを あつめはじめた…';
const VEIL_TELL = 'ぬしを、すなが つつみはじめた…';
const REACT = 'ぬしから、すなが はなれていく!';
const FIZZLE = 'しかし すなは あつまらなかった!';
const NOTHING = 'しかし なにも おこらなかった!';
const boss = (over: Partial<MonsterDef> = {}): MonsterDef => ({
  ...(TEST_MONSTERS[0] as MonsterDef), id: 'orb-boss', name: 'ためしのぬし', storyOnly: true, hp: 900, ability: undefined, abilities: undefined, drops: [],
  itemReaction: { itemId: 'test-orb', text: REACT, fizzle: FIZZLE },
  debuffs: [{ name: 'すなの よろい', turns: 3, chance: 1, status: 'defUp', target: 'self', magnitude: 0.6 }],
  patternSets: [{ patterns: [{ weight: 1, steps: [
    { move: 'attack' },
    { move: 'drain', name: 'すなすい', amount: 0.1, heal: 0.1, tell: TELL, sealable: true },
    { move: 'debuff', index: 0, tell: VEIL_TELL, sealable: true },
  ] }] }],
  ...over,
} as MonsterDef);
const putItems = (...extra: ItemDefData[]) => setItemOverrides({ items: [...activeItems(), ...extra], equipment: [...activeEquipment()] });
const start = (over: Partial<MonsterDef> = {}, extras: object = {}) => {
  setMonsterOverrides([...TEST_MONSTERS, boss(over)] as never);
  return startBattle('warrior', 30, 1, '勇者', 1, 11, 0, undefined, { monsterId: 'orb-boss', story: { canFlee: false }, battleItems: { 'test-orb': 1 }, ...extras } as never);
};
const texts = (s: BattleState) => s.lastEvents.map((e) => e.text);
const use = (s: BattleState) => resolveTurn(s, 'item', undefined, 0, 'test-orb');
beforeEach(() => putItems(ORB));
afterEach(() => setItemOverrides(null));

describe('ボスが反応する だいじなもの (D-BOSSITEM-001)', () => {
  it('使ってもなくならない', () => {
    const s = use(start());
    expect(texts(s)).toContain('勇者は ためしのたまを つかった!');
    expect(s.battleItems).toEqual({ 'test-orb': 1 });
    expect(materialsAfterBattleUse({ 'test-orb': 1 }, s)).toEqual({ 'test-orb': 1 });
  });
  it('前ぶれのあとに使うと、その手が不発になり、そのあとは前ぶれも出ず ふつうの攻撃になる', () => {
    let s = resolveTurn(start(), 'guard');
    expect(texts(s)).toContain(TELL);
    const hp = s.player.hp;
    s = use(s);
    const t = texts(s);
    expect(t.indexOf(REACT)).toBeGreaterThan(t.indexOf('勇者は ためしのたまを つかった!'));
    expect(t.indexOf(FIZZLE)).toBeGreaterThan(t.indexOf(REACT));
    expect(s.player.hp).toBe(hp);
    for (let i = 0; i < 6; i++) {
      s = resolveTurn(s, 'guard');
      for (const x of [TELL, VEIL_TELL, FIZZLE]) expect(texts(s)).not.toContain(x);
      expect(texts(s).some((x) => x.startsWith('ためしのぬしのこうげき!')), texts(s).join(' / ')).toBe(true);
      expect(s.monster.statuses ?? []).toEqual([]);
    }
  });
  it('すでに まとっている強化は、反応した時点で消える', () => {
    let s = start();
    for (let i = 0; i < 3; i++) s = resolveTurn(s, 'guard');
    expect((s.monster.statuses ?? []).some((x) => x.id === 'defUp')).toBe(true);
    s = use(s);
    expect((s.monster.statuses ?? []).some((x) => x.id === 'defUp')).toBe(false);
  });
  it('反応しない敵・2 回目は なにも おこらない', () => {
    expect(texts(use(start({ itemReaction: { itemId: 'other-orb', text: REACT, fizzle: FIZZLE } })))).toContain(NOTHING);
    const again = use(use(start()));
    expect(texts(again)).toContain(NOTHING);
    expect(texts(again)).not.toContain(REACT);
  });
  it('仲間が使っても同じで、素早い敵でも前ぶれのターンに間に合う', () => {
    let s = start({ stats: [20, 20, 999, 20, 20] });
    s = { ...s, allies: [s.player, { ...s.player, name: 'なかま', statuses: [], job: { archetype: 'warrior', level: 30 } }], enemies: [s.monster] };
    s = resolveTurnMulti(s, 'guard');
    expect(texts(s)).toContain(TELL);
    s = resolveTurnMulti(s, 'guard', undefined, 0, 0, undefined, [undefined, { command: 'item', skillIndex: 0, targetIndex: 0, itemId: 'test-orb' }]);
    expect(texts(s)).toContain('なかまは ためしのたまを つかった!');
    expect(texts(s)).toContain(FIZZLE);
    expect(s.battleItems).toEqual({ 'test-orb': 1 });
  });
  it('止める手が drain でなくても、素早い敵の大技が当たる前に使える (1 人でもパーティでも)', () => {
    const strike = { stats: [20, 20, 999, 20, 20], patternSets: [{ patterns: [{ weight: 1, steps: [{ move: 'attack' }, { move: 'strike', name: 'すなうち', power: 2, tell: TELL, sealable: true }] }] }] } as never;
    const solo = use(resolveTurn(start(strike), 'guard'));
    expect(texts(solo)).toContain(FIZZLE);
    let s = start(strike);
    s = { ...s, allies: [s.player, { ...s.player, name: 'なかま', statuses: [], job: { archetype: 'warrior', level: 30 } }], enemies: [s.monster] };
    s = resolveTurnMulti(resolveTurnMulti(s, 'guard'), 'item', undefined, 0, 0, 'test-orb');
    expect(texts(s)).toContain(FIZZLE);
  });
  it('不発の行には、その手の名前が出る (弱体の名前と取りちがえない)', () => {
    const s = use(resolveTurn(start({ cancels: [{ kind: 'both', name: 'かきけし' }], patternSets: [{ patterns: [{ weight: 1, steps: [{ move: 'attack' }, { move: 'cancel', index: 0, tell: TELL, sealable: true }] }] }] } as never), 'guard'));
    expect(texts(s)).toContain('ためしのぬしの かきけし!');
  });
  it('はじめの姿で使っても、次の姿の手は止まらない', () => {
    setMonsterOverrides([...TEST_MONSTERS, boss(), boss({ id: 'orb-first', hp: 1 })] as never);
    let s = startBattle('warrior', 30, 1, '勇者', 1, 11, 0, undefined, { monsterId: 'orb-first', story: { canFlee: false, next: ['orb-boss'] }, battleItems: { 'test-orb': 1 } } as never);
    s = use(s);
    expect(texts(s)).toContain(REACT);
    for (let i = 0; i < 20 && s.monsterId === 'orb-first'; i++) s = resolveTurn(s, 'attack');
    expect(s.monsterId).toBe('orb-boss');
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) { s = resolveTurn(s, 'guard'); seen.push(...texts(s)); }
    expect(seen).toContain(TELL);
  });
});

describe('データの検査 (D-BOSSITEM-001)', () => {
  it('だいじなもの は効果を持てず、ふつうのどうぐは効果が要る', () => {
    expect(() => putItems({ id: 'bad', name: 'わるい', key: true, battle: { effects: [{ kind: 'heal', amount: 30 }] } })).toThrow(/key/);
    expect(() => putItems({ id: 'bad', name: 'わるい', battle: { effects: [] } })).toThrow(/effects/);
    expect(() => putItems({ ...ORB, id: 'bad', price: { power: 1, materials: 0 } })).toThrow(/price/);
  });
  it('sealable は前ぶれが要り、itemReaction は全部の欄が要る', () => {
    const steps = (x: unknown) => ({ patternSets: [{ patterns: [{ weight: 1, steps: x }] }] }) as never;
    expect(() => start(steps([{ move: 'attack' }, { move: 'attack', sealable: true }]))).toThrow(/sealable/);
    expect(() => start({ itemReaction: undefined } as never)).toThrow(/sealable/);
    expect(() => start({ itemReaction: { itemId: '', text: 'a', fizzle: 'b' } } as never)).toThrow(/itemReaction/);
  });
});
