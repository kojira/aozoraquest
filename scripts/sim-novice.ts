/**
 * 見習い (診断なし。D-DIAG-GATE-001) の tier1 勝率。とくぎ無し・装備なし・ひとり。
 * 目標: Lv1〜3 で 6〜7 割 (遊べるが、どの職よりはっきり弱い)。比べるために職の最小/中央も出す。
 * 実行: pnpm exec tsx scripts/sim-novice.ts (MONSTERS_JSON = `node scripts/admin-data.mjs get monsters` の出力で dev の敵。無ければ fixture)
 */
import { readFileSync } from 'node:fs';
import '../packages/core/src/__tests__/helpers/monster-setup.js'; // モンスターはコードに無い (D-MONSTER-001)。テスト用 fixture を入れる
import { decodeMonstersFromRecord, setMonsterOverrides, ARCHETYPES, BATTLE_TUNING, NOVICE_ID, resolveTurn, skillMpCostOf, startBattle, type Command, type HeroClass } from '../packages/core/src/index.js';

// dev の実データの敵 (sim-party-lib と同じ読み方)。
if (process.env.MONSTERS_JSON) setMonsterOverrides(decodeMonstersFromRecord(JSON.parse(readFileSync(process.env.MONSTERS_JSON, 'utf8')).value.monsters));

const play = (job: HeroClass, lv: number, seed: number, first = false): string => {
  // first = ふたばの近くの最初の戦い (sky-slime 固定)。チュートリアルで手に入る ナイフ + ぬののふく を着る。
  let s = startBattle(job, lv, 1, 'x', 1, seed, BATTLE_TUNING.herbCarryMax, undefined, { tonics: BATTLE_TUNING.tonicCarryMax, ...(first ? { monsterId: 'sky-slime', equipIds: ['wp-knife', 'ar-cloth'] } : {}) });
  const hasSkill = s.playerSkills.length > 0;
  for (let i = 0; i < 80 && s.outcome === 'ongoing'; i++) {
    const p = s.player;
    const cmd: Command =
      s.herbs > 0 && p.hp < p.maxHp * 0.4 ? 'herb'
      : s.monster.charging ? 'guard'
      : hasSkill && p.mp >= skillMpCostOf(p) ? 'skill'
      : 'attack';
    s = resolveTurn(s, cmd);
  }
  return s.outcome;
};
const rate = (job: HeroClass, lv: number, first = false): number => {
  const N = 1000;
  let w = 0;
  for (let seed = 0; seed < N; seed++) if (play(job, lv, seed, first) === 'win') w++;
  return Math.round((w / N) * 1000) / 10;
};
console.log(`最初の戦い (sky-slime, Lv1, ナイフ + ぬののふく): 見習い ${rate(NOVICE_ID, 1, true)}%`);
if (process.env.NOVICE_ONLY) { for (const lv of [1, 2, 3, 5]) console.log(`Lv${lv}: 見習い ${rate(NOVICE_ID, lv)}%`); process.exit(0); }
for (const lv of [1, 2, 3, 5]) {
  const jobs = ARCHETYPES.map((j) => rate(j, lv)).sort((a, b) => a - b);
  console.log(`Lv${lv}: 見習い ${rate(NOVICE_ID, lv)}% / 職 min ${jobs[0]}% med ${jobs[8]}% max ${jobs[15]}%`);
}
