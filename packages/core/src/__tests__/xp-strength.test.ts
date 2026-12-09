/**
 * 勝利 XP は戦闘での実際の強さから (D-XP-001)。
 * オーナー: 「そらいろスライムは少し強いのに経験値が3なのは解せません」。
 * 手で付けた xp は D-BALANCE-002/003 で敵の Lv・帯・tier の倍率が変わっても動かず、くもいろスライム (Lv6) と
 * そらいろスライム (Lv1) が同じ 3 だった。XP は戦闘と同じ monsterCombatant の値から出す。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { battleXpFor, monsterStrength, setMonsterOverrides, MONSTERS, MONSTERS_BY_ID, type MonsterDef } from '../index.js';
import { TEST_MONSTERS } from './helpers/monster-fixture.js';

const slime = (id: string, over: Partial<MonsterDef> = {}): MonsterDef =>
  ({ id, name: id, species: 'slime', level: 1, tier: 1, stats: [7, 7, 8, 6, 10], hp: 5, drops: [], intro: 'て。', ...over });

describe('勝利 XP は戦闘での実際の強さから (D-XP-001)', () => {
  afterEach(() => setMonsterOverrides(TEST_MONSTERS));

  it('同じ比率でも 想定 Lv が高い敵 (= 戦闘で強い) ほど XP が多い', () => {
    // くもいろスライム (Lv6) と そらいろスライム (Lv1) は同じ比率・同じ hp。以前はどちらも xp 3。
    setMonsterOverrides([slime('lv1'), slime('lv6', { level: 6 }), slime('lv9', { level: 9 }), slime('t2', { tier: 2 }), slime('t2b', { tier: 2 }), slime('t2c', { tier: 2 })]);
    expect(battleXpFor('lv6')).toBeGreaterThan(battleXpFor('lv1'));
    expect(battleXpFor('lv9')).toBeGreaterThan(battleXpFor('lv6'));
  });

  it('dev の tier1 の顔ぶれ (D-BALANCE-003 の Lv・比率): そらいろ < くもいろ < くさいろ、強い ころころムシ・ほらあなコウモリ が多い', () => {
    // 以前の手の xp: そらいろ 3・くもいろ 3・くさいろ 4・すなウサギ 6・ころころムシ 6・ほらあなコウモリ 12
    const dev = (id: string, level: number, hp: number, stats: MonsterDef['stats'], over: Partial<MonsterDef> = {}) => slime(id, { level, hp, stats, ...over });
    setMonsterOverrides([
      dev('sky-slime', 1, 5, [7, 7, 8, 6, 10]), dev('kumoiro-slime', 6, 5, [7, 7, 8, 6, 10]), dev('grass-slime', 9, 9, [8, 8, 7, 6, 10]),
      dev('suna-usagi', 8, 7, [10, 6, 24, 6, 16]), dev('cave-bat', 11, 11, [12, 8, 26, 6, 12]), dev('korokoro-mushi', 13, 13, [9, 18, 4, 4, 10]),
      dev('red-slime', 11, 8, [13, 12, 10, 8, 12], { spawnWeight: 0.4, ability: 'fleer' }),
    ]);
    const xp = (id: string) => battleXpFor(id);
    expect(xp('kumoiro-slime')).toBeGreaterThan(xp('sky-slime'));
    expect(xp('grass-slime')).toBeGreaterThan(xp('kumoiro-slime'));
    expect(xp('korokoro-mushi')).toBeGreaterThan(xp('grass-slime'));
    expect(xp('korokoro-mushi')).toBeGreaterThan(xp('suna-usagi'));
    expect(xp('cave-bat')).toBeGreaterThan(xp('suna-usagi'));
    // そらいろスライム (ふたばの村のそばの最初の敵) はいちばん少ないまま
    for (const id of ['kumoiro-slime', 'grass-slime', 'suna-usagi', 'cave-bat', 'korokoro-mushi', 'red-slime']) expect(xp(id)).toBeGreaterThan(xp('sky-slime'));
    // あかいスライム (めずらしい・逃げる) は帯でいちばん多い
    for (const id of ['grass-slime', 'cave-bat', 'korokoro-mushi']) expect(xp('red-slime')).toBeGreaterThan(xp(id));
  });

  it('同じ tier の道の敵は、強さが上なら XP も下回らない (めずらしい敵・逃げる敵・xp の上書きを除く)', () => {
    // テストの顔ぶれは xp を書いてあるので、外して決まりで出す
    setMonsterOverrides(TEST_MONSTERS.map((m) => { if (m.flatDef !== undefined) return m; const { xp: _xp, ...rest } = m; return rest; }));
    let pairs = 0;
    for (let t = 1; t <= 8; t++) {
      const road = MONSTERS.filter((m) => m.tier === t && !m.storyOnly && m.xp === undefined && (m.spawnWeight ?? 1) >= 1)
        .sort((a, b) => monsterStrength(a) - monsterStrength(b));
      for (let i = 1; i < road.length; i++) {
        const [weak, strong] = [road[i - 1]!, road[i]!];
        expect(battleXpFor(strong.id), `tier${t}: ${strong.id} (強さ ${monsterStrength(strong).toFixed(0)}) >= ${weak.id} (${monsterStrength(weak).toFixed(0)})`)
          .toBeGreaterThanOrEqual(battleXpFor(weak.id));
        pairs++;
      }
    }
    expect(pairs).toBeGreaterThanOrEqual(5);
  });

  it('XP は強さの 0.45 乗に比例する (強さが 4 倍なら XP は約 1.9 倍)', () => {
    setMonsterOverrides([slime('a', { level: 1, hp: 20 }), slime('b', { level: 1, hp: 20, stats: [28, 7, 8, 6, 10] }), slime('c'), slime('d')]);
    const ratio = monsterStrength(MONSTERS_BY_ID['b']!) / monsterStrength(MONSTERS_BY_ID['a']!);
    expect(battleXpFor('b') / battleXpFor('a')).toBeCloseTo(ratio ** 0.45, 0);
  });

  it('めずらしい敵 (×1.5)・逃げる敵 (×2) は同じ強さのふつうの敵より多い', () => {
    const hp = 30;
    setMonsterOverrides([
      slime('plain', { hp }), slime('rare', { hp, spawnWeight: 0.4 }), slime('fleer', { hp, ability: 'fleer' }),
      slime('both', { hp, spawnWeight: 0.4, ability: 'fleer' }), slime('x'), slime('y'),
    ]);
    // 丸める前に掛けるので、丸めた値どうしの比は ±1 ずれうる
    const plain = battleXpFor('plain');
    expect(Math.abs(battleXpFor('rare') - plain * 1.5)).toBeLessThanOrEqual(1);
    expect(Math.abs(battleXpFor('fleer') - plain * 2)).toBeLessThanOrEqual(1);
    expect(Math.abs(battleXpFor('both') - plain * 3)).toBeLessThanOrEqual(1.5);
    expect(battleXpFor('rare')).toBeGreaterThan(plain);
  });

  it('xp を書いた敵 (ストーリーの敵・メタル系) はその値のまま', () => {
    expect(battleXpFor('stray-slime')).toBe(100);
    setMonsterOverrides([slime('boss', { storyOnly: true, level: 16, hp: 110, xp: 30 }), slime('p'), slime('q'), slime('r')]);
    expect(battleXpFor('boss')).toBe(30);
  });
});
