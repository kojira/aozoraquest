/**
 * 台本負けのストーリー戦 (scripted)。序盤の X 戦のように「負けて話が進む」戦闘。
 * - 勝敗の決まり方はふつうと同じ: 主人公の HP が 0 になったら lose (止めない・決まったターンで終わらない)
 * - 群れのとき (仲間がいる) は、仲間まで全員倒れたら lose (D-HOMURA-SHOW-001)
 * - そのターンの終わりに、データの地の文 (lines) を出す
 * - 検証: scripted は真偽値、loseFlag 必須、敵は 1 体だけ。地の文は 1〜30 ターン・120 字まで
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  resolveTurn, resolveTurnMulti, setMonsterOverrides, setStory, startBattle, storyBattleOpen, validateStory, StoryDataError,
  type MonsterDef, type StoryBattleDef,
} from '../index.js';
import { TEST_MONSTERS } from './helpers/monster-fixture.js';

const mon = (id: string, over: Partial<MonsterDef> = {}): MonsterDef => ({
  id, name: id, species: 'slime', level: 1, tier: 1, stats: [7, 5, 6, 2, 4], hp: 5, drops: [], intro: 'て。', ...over,
});
const MONS = [mon('a'), mon('b'), mon('c'),
  mon('crusher', { storyOnly: true, tier: 3, level: 99, hp: 9999, stats: [999, 999, 999, 1, 1] }),
  mon('pillow', { storyOnly: true, tier: 3, level: 1, hp: 9999, stats: [1, 999, 1, 1, 1] })];
const def = (over: Partial<StoryBattleDef> = {}): StoryBattleDef => ({
  id: 'b-x', monsterId: 'crusher', count: 1, winFlag: 'beat-x', loseFlag: 'lost-x', canFlee: false, scripted: true, ...over,
});
const start = (monsterId: string, scripted: boolean) =>
  startBattle('warrior', 5, 5, 'たびびと', 1, 42, 0, undefined, { monsterId, story: { canFlee: false, ...(scripted ? { scripted: true } : {}) } });

describe('台本負けのストーリー戦 (scripted)', () => {
  afterEach(() => { setStory(null); setMonsterOverrides(TEST_MONSTERS); });

  it('倒しきる一撃で主人公の HP は 0 になり、その場で lose になる (1 で止めない)', () => {
    setMonsterOverrides(MONS);
    const s = start('crusher', true);
    expect(s.story).toEqual({ canFlee: false, scripted: true });
    const next = resolveTurn(s, 'attack');
    expect(next.player.hp).toBe(0);
    expect(next.outcome).toBe('lose');
  });

  it('決まったターンでは終わらない (倒れないかぎり続く)', () => {
    setMonsterOverrides(MONS);
    let s = start('pillow', true);
    for (let t = 1; t <= 10; t++) { s = resolveTurn(s, 'guard'); expect(s.outcome).toBe('ongoing'); }
    expect(s.player.hp).toBeGreaterThan(0);
  });

  it('仲間がいれば、主人公が倒れても仲間が残るあいだは続き、全員倒れたら lose', () => {
    setMonsterOverrides(MONS);
    const s = start('pillow', true);
    const ally = { ...s.player, name: 'なかま', hp: 30, maxHp: 30 };
    const multi = { ...s, player: { ...s.player, hp: 0 }, allies: [{ ...s.player, hp: 0 }, ally], enemies: [s.monster] };
    expect(resolveTurnMulti(multi, 'guard').outcome).toBe('ongoing');
    const wiped = { ...multi, allies: [{ ...s.player, hp: 0 }, { ...ally, hp: 0 }] };
    expect(resolveTurnMulti({ ...wiped, monster: { ...s.monster } }, 'guard').outcome).toBe('lose');
  });

  it('地の文 (lines) はそのターンの終わりに 1 回だけ出る', () => {
    setMonsterOverrides(MONS);
    let s = startBattle('warrior', 5, 5, 'たびびと', 1, 42, 0, undefined, { monsterId: 'pillow', story: { canFlee: false, scripted: true, lines: [{ turn: 2, text: '（ほのおが ゆれた。）' }] } });
    s = resolveTurn(s, 'guard');
    expect(s.lastEvents.map((e) => e.text)).not.toContain('（ほのおが ゆれた。）');
    s = resolveTurn(s, 'guard');
    expect(s.lastEvents.at(-1)?.text).toBe('（ほのおが ゆれた。）');
    s = resolveTurn(s, 'guard');
    expect(s.lastEvents.map((e) => e.text)).not.toContain('（ほのおが ゆれた。）');
  });

  it('scripted でなければ今までどおり (HP 0 で lose、ターンで終わらない)', () => {
    setMonsterOverrides(MONS);
    expect(resolveTurn(start('crusher', false), 'attack').player.hp).toBe(0);
    let s = start('pillow', false);
    for (let t = 0; t < 3; t++) s = resolveTurn(s, 'guard');
    expect(s.outcome).toBe('ongoing');
  });

  it('検証: scripted は真偽値、loseFlag 必須、敵は 1 体だけ', () => {
    setMonsterOverrides(MONS);
    expect(() => validateStory({ battles: [def()] })).not.toThrow();
    const { loseFlag: _drop, ...noLose } = def();
    const bad = [noLose as StoryBattleDef, def({ count: 2 }), def({ scripted: 'yes' as unknown as boolean }),
      def({ lines: [{ turn: 0, text: 'x' }] }), def({ lines: [{ turn: 2, text: '' }] }), def({ lines: [{ turn: 2, text: 'あ'.repeat(121) }] })];
    expect(() => validateStory({ battles: [def({ lines: [{ turn: 2, text: '（ほのおが ゆれた。）' }] })] })).not.toThrow();
    for (const b of bad) expect(() => validateStory({ battles: [b] })).toThrow(StoryDataError);
  });
  it('台本負けは一度きり: 負けたら (loseFlag) もう始まらない。ふつうのボスは負けても挑みなおせる (D-STORY-X-001)', () => {
    expect(storyBattleOpen(def(), ['letter'], ['letter'])).toBe(true);
    expect(storyBattleOpen(def(), ['letter'], ['letter', 'lost-x'])).toBe(false);
    expect(storyBattleOpen(def(), ['letter'], ['letter', 'beat-x'])).toBe(false);
    expect(storyBattleOpen(def({ scripted: false }), undefined, ['lost-x'])).toBe(true);
  });
});
