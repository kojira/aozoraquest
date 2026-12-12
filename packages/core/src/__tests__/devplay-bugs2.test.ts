/**
 * 通しプレイ D-DEVPLAY-004 の戦闘の不具合 (D-DEVPLAY-BUGS-002)。
 * - L-05: 魔法反射 (かがみのはね) は呪文だけを返す。どうぐ (みずでっぽう) は返さず、弱点の量も数える
 * - L-04: 敵が強化を立てる手の前に うちけし を出したら、空ぶりの理由を出す。敵の強化 (とげの盾) が切れたら 1 行
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  activeEquipment, activeItems, resolveTurn, setItemOverrides, setMonsterOverrides, startBattle,
  type BattleState, type ItemDefData, type MonsterDef,
} from '../index.js';
import { TEST_MONSTERS } from './helpers/monster-fixture.js';

const MIZU: ItemDefData = { id: 'test-mizu', name: 'みずでっぽう', battle: { effects: [{ kind: 'fixedDamage', min: 8, max: 8, target: 'oneEnemy', element: 'water' }] } };
const boss = (over: Partial<MonsterDef>): MonsterDef => ({
  ...(TEST_MONSTERS[0] as MonsterDef), id: 'mb-bugs2', name: 'ためしのぬし', storyOnly: true, hp: 400, mp: 200, element: 'fire', drops: [],
  ability: undefined, abilities: undefined, stats: [5, 5, 0, 20, 5], tier: 2, ...over,
} as MonsterDef);
function start(over: Partial<MonsterDef>, extras: Record<string, unknown> = {}, job: 'warrior' | 'sage' = 'warrior', lv = 5): BattleState {
  setMonsterOverrides([...TEST_MONSTERS, boss(over)] as never);
  return startBattle(job, lv, 1, 'hero', 1, 7, 0, undefined, { monsterId: 'mb-bugs2', story: { canFlee: false }, ...extras } as never);
}
const has = (s: BattleState, id: string) => (s.monster.statuses ?? []).some((x) => x.id === id);

afterEach(() => { setMonsterOverrides(TEST_MONSTERS); setItemOverrides(null); });

describe('L-05 魔法反射は呪文だけ', () => {
  it('かがみのはね の上から みずでっぽう を使うと、はね返らずに当たる (弱点の量も数える)', () => {
    setItemOverrides({ items: [...activeItems(), MIZU], equipment: [...activeEquipment()] });
    const s0 = start({}, { battleItems: { 'test-mizu': 1 } });
    const reflecting: BattleState = { ...s0, monster: { ...s0.monster, weakDmg: 0, statuses: [{ id: 'magicReflect', turns: 3 }] } };
    const s1 = resolveTurn(reflecting, 'item', 11, undefined, 'test-mizu');
    expect(s1.lastEvents.some((e) => e.text.startsWith('呪文は はね返された!'))).toBe(false);
    expect(s1.monster.hp).toBeLessThan(s0.monster.hp);
    expect(s1.monster.weakDmg ?? 0).toBeGreaterThan(0);
  });

  it('呪文 (とくぎ) は今までどおり はね返る', () => {
    const s0 = start({});
    const reflecting = { ...s0, monster: { ...s0.monster, statuses: [{ id: 'magicReflect' as const, turns: 3 }] }, playerSkills: [{ kind: 'mage-flame', name: '火炎術式' }] } as BattleState;
    const s1 = resolveTurn(reflecting, 'skill', 11, 0);
    expect(s1.lastEvents.some((e) => e.text.startsWith('呪文は はね返された!'))).toBe(true);
    expect(s1.monster.hp).toBe(s0.monster.hp);
  });
});

describe('L-04 とげの盾と うちけし', () => {
  const SHIELD = { name: 'いしの とげ', status: 'thorns' as const, chance: 1, turns: 2, target: 'self' as const, magnitude: 1.5 };
  const TELL = '石のすきまから、とがったかけらがのぞいた…';
  const golem = { debuffs: [SHIELD], patternSets: [{ patterns: [{ weight: 1, steps: [{ move: 'attack' as const }, { move: 'debuff' as const, index: 0, tell: TELL }, { move: 'attack' as const }, { move: 'attack' as const }] }] }] };

  it('盾を立てる手の前ぶれのターンに うちけし を出すと「まだ 出ていない」と理由が出る', () => {
    let s = start(golem, {}, 'sage', 20);
    s = resolveTurn(s, 'guard', 3);
    expect(s.lastEvents.some((e) => e.text === TELL)).toBe(true);
    const dispel = s.playerSkills.findIndex((k) => k.kind === 'support-dispel-all');
    expect(dispel).toBeGreaterThanOrEqual(0);
    // 敵が先に動くと盾が立って消えるので、敵をいちばん遅くする (つぎの手は前ぶれのある手ではないので最後には回らない)
    s = resolveTurn({ ...s, monster: { ...s.monster, agi: 0 }, player: { ...s.player, agi: 999 } }, 'skill', 5, dispel);
    expect(s.lastEvents.map((e) => e.text)).toContain('しかし ためしのぬしの いしの とげは まだ 出ていない!');
    expect(s.lastEvents.some((e) => e.text.includes('なにも おこらなかった'))).toBe(false);
  });

  it('盾も ためも無い敵には今までどおり「なにも おこらなかった」', () => {
    let s = start({}, {}, 'sage', 20);
    const dispel = s.playerSkills.findIndex((k) => k.kind === 'support-dispel-all');
    s = resolveTurn(s, 'skill', 5, dispel);
    expect(s.lastEvents.some((e) => e.text === 'しかし ためしのぬしには なにも おこらなかった!')).toBe(true);
  });

  it('とげの盾は turns で切れ、切れたターンに 1 行出る (うちけし が無くても消える)', () => {
    let s = start(golem);
    const seen: string[] = [];
    let up = 0, down = 0;
    for (let t = 0; t < 12 && s.outcome === 'ongoing'; t++) {
      s = resolveTurn({ ...s, player: { ...s.player, hp: s.player.maxHp } }, 'guard', 100 + t);
      seen.push(...s.lastEvents.map((e) => e.text));
      if (has(s, 'thorns')) up++; else down++;
    }
    expect(up).toBeGreaterThan(0);
    expect(down).toBeGreaterThan(2);
    expect(seen).toContain('ためしのぬしの いしの とげが きえた!');
  });
});
