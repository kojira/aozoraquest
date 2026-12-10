/**
 * tier2 の入口を おすすめ Lv の本物の 3 人で越える (D-T2CALIB-001)。
 * 通しプレイ D-DEVPLAY-002 で むぎばたけ → きつつき を 4 回全滅した組 (2 体) を、同じ人・同じ装備で戦わせる。
 * 戦闘の式は本物と同じだった (1 撃・回復・ひかりあび が通しプレイの記録と合う)。ずれていたのは sim の前提 (Lv14・やくそう 40・2 段目の仲間)。
 * - 本物の 3 人: 戦士 Lv11 (てつのつるぎ・1 段目の防具)、巫女 Lv9 (自分の 1 段目)、魔法使い Lv10 (ギルドの貸し出し)。やくそう 8。
 * - 敵は dev のデータの値 (帯 1 の 4 体と、かすみ (帯 2) の 2 体)。前の値では 2 体の組に 2〜41% しか勝てなかった。
 * - 下げるのは HP・攻撃の比率・からみヅタの回復・きりミミズクの呪文 (Lv・まもり・すばやさは同じ)。弱い・ふつう・強い の並び (強さの順) は変えない。
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  BATTLE_TUNING, MONSTERS_BY_ID, guildIssuedGear, monsterCombatant, monsterStrength, partyMembers, resolveTurnMulti, setMonsterOverrides, startBattle, createRng,
  type MonsterDef, type GearSelection,
} from '../index.js';
import { TEST_MONSTERS } from './helpers/monster-fixture.js';

const T1 = TEST_MONSTERS.filter((m) => m.tier === 1);
type Mon = Pick<MonsterDef, 'id' | 'level' | 'hp' | 'stats'> & Partial<MonsterDef>;
const mon = (m: Mon, bands?: number[]): MonsterDef => ({ name: m.id, species: 'slime', tier: 2, drops: [], intro: 'て。', ...(bands ? { bands } : {}), ...m } as MonsterDef);

/** dev の前の値 (D-T2HUB-001 のあと)。 */
const BEFORE: Mon[] = [
  { id: 'karami-zuta', level: 14, hp: 32, stats: [60, 175, 28, 34, 12], ability: 'healer', healAmount: 10, abilityParams: { healChance: 0.6 } },
  { id: 'glow-shroom', level: 11, hp: 32, stats: [60, 175, 28, 34, 12] },
  { id: 'will-o-wisp', level: 14, hp: 23, stats: [53, 124, 35, 45, 12] },
  { id: 'moss-slime', level: 11, hp: 26, stats: [60, 139, 39, 34, 12] },
];
/** この変更の値 (dev のデータに書く)。HP 4〜5 割・攻撃 6 割・ひかりあび 5。本物の通しプレイ (1 戦 1P・やくそう 5〜7) の 1 回目 (攻撃 8 割) でも
 *  道の削りで 区間ごとに 2〜4 回 全滅したので、2 回目で 攻撃を 6 割に下げた (D-T2CALIB-001)。 */
const AFTER: Mon[] = [
  { id: 'karami-zuta', level: 14, hp: 12, stats: [36, 175, 28, 34, 12], ability: 'healer', healAmount: 5, abilityParams: { healChance: 0.6 } },
  { id: 'glow-shroom', level: 11, hp: 13, stats: [36, 175, 28, 34, 12] },
  { id: 'will-o-wisp', level: 14, hp: 12, stats: [32, 124, 35, 45, 12] },
  { id: 'moss-slime', level: 11, hp: 10, stats: [36, 139, 39, 34, 12] },
];
/** かすみ (帯 2) の 4 章の依頼の敵。前 → この変更 (HP 6 割・攻撃 6 割、かぜのうず 8〜12 → 6〜9)。 */
const HUB_BEFORE: Mon[] = [
  { id: 'kiri-mimizuku', level: 14, hp: 32, stats: [86, 104, 57, 51, 12], ability: 'caster', spell: { max: 12, min: 8, name: 'かぜのうず', target: 'all', element: 'wind' } },
  { id: 'gale-raven', level: 14, hp: 29, stats: [82, 124, 19, 30, 14] },
];
const HUB_AFTER: Mon[] = [
  { ...HUB_BEFORE[0]!, hp: 20, stats: [52, 104, 57, 51, 12], spell: { max: 9, min: 6, name: 'かぜのうず', target: 'all', element: 'wind' } },
  { ...HUB_BEFORE[1]!, hp: 18, stats: [50, 124, 19, 30, 14] },
];

const load = (band1: Mon[], hub: Mon[]) => setMonsterOverrides([...T1, ...band1.map((m) => mon(m)), ...hub.map((m) => mon(m, [2, 3]))]);

const HERO: GearSelection = {
  weapon: { id: 'wp-sword-g2', level: 0 }, armor: { id: 'ar-leather', level: 0 }, shield: { id: 'sh-wood', level: 1 },
  head: { id: 'hd-leather-hat', level: 1 }, feet: { id: 'ft-cloth-shoes', level: 4 }, charm: { id: 'ch-traveler', level: 2 },
};
const MATES = () => [
  { id: 'momo', name: 'モモ', archetype: 'miko' as const, level: 9, gear: { weapon: { id: 'wp-knife', level: 1 }, armor: { id: 'ar-cloth', level: 0 }, head: { id: 'hd-leather-hat', level: 3 }, feet: { id: 'ft-cloth-shoes', level: 2 }, charm: { id: 'ch-traveler', level: 2 } } },
  { id: 'hotaru', name: 'ホタル', archetype: 'mage' as const, level: 10, gear: guildIssuedGear('mage', 1) },
];

/** 2 体の組と、全快から やくそう 8 で戦う (主人公は いちばん前の敵を たたかう・4 割を切った人に やくそう。仲間は おまかせ)。勝った割合。 */
function winRate(ids: [string, string], n = 200): number {
  const r = createRng(20261210);
  let win = 0;
  for (let t = 0; t < n; t++) {
    const seed = (r() * 2 ** 32) >>> 0;
    let s = startBattle('warrior', 11, 1, 'q', 2, seed, 8, undefined, { gear: HERO, monsterId: ids[0], extraEnemies: 0, vitalsVariance: BATTLE_TUNING.monsterVitalsVariance });
    const second = monsterCombatant(MONSTERS_BY_ID[ids[1]]!, BATTLE_TUNING.monsterVitalsVariance, createRng(seed + 1));
    s = { ...s, allies: [s.player, ...partyMembers(MATES(), 11).map((m) => m.combatant)], enemies: [s.monster, second] };
    for (let i = 0; i < 80 && s.outcome === 'ongoing'; i++) {
      const alive = s.allies!.filter((a) => a.hp > 0);
      const low = [...alive].sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0]!;
      s = s.herbs > 0 && low.hp < low.maxHp * 0.4 ? resolveTurnMulti(s, 'herb', undefined, 0, alive.indexOf(low)) : resolveTurnMulti(s, 'attack', undefined, 0, 0);
    }
    if (s.outcome === 'win') win++;
  }
  return win / n;
}

describe('tier2 の入口を 本物の 3 人で越える (D-T2CALIB-001)', () => {
  afterEach(() => setMonsterOverrides(TEST_MONSTERS));
  const PAIRS: Array<[string, string]> = [['will-o-wisp', 'will-o-wisp'], ['karami-zuta', 'will-o-wisp'], ['moss-slime', 'karami-zuta'], ['karami-zuta', 'karami-zuta']];

  it('前の値: 通しプレイで全滅した 2 体の組に、本物の 3 人は 6 割も勝てない (sim が楽観的だった)', () => {
    load(BEFORE, HUB_BEFORE);
    const rates = PAIRS.map((p) => winRate(p));
    expect(Math.min(...rates)).toBeLessThan(0.6);
  });

  it('この変更の値: 同じ組に 9 割以上勝つ (やくそう 8 で)', () => {
    load(AFTER, HUB_AFTER);
    for (const p of PAIRS) expect(winRate(p), p.join('+')).toBeGreaterThanOrEqual(0.9);
  });

  it('下げても 強さの順は同じ (こけスライム < ヒカリダケ < あおい鬼火 < からみヅタ)、かすみの 2 体は 帯 1 のどれよりも強い', () => {
    load(AFTER, HUB_AFTER);
    const s = (id: string) => monsterStrength(MONSTERS_BY_ID[id]!);
    const band1 = ['moss-slime', 'glow-shroom', 'will-o-wisp', 'karami-zuta'].map(s);
    expect([...band1].sort((a, b) => a - b)).toEqual(band1);
    expect(Math.min(s('kiri-mimizuku'), s('gale-raven'))).toBeGreaterThan(Math.max(...band1));
  });
});
