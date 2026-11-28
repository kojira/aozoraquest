/**
 * **見習い** (D-DIAG-GATE-001)。いまの名前空間に気質診断が無い (または職が不正な) 主人公の職。
 * 世界は歩けるが、とくぎ・職のパッシブ・MP 特性・職の専用品は無く、素のステータスも低い。
 * 診断すると本当の職になり、見習いで積んだ経験値はその職へ引き継ぐ (`heroJobXpOf`)。
 *
 * 見習いは `ARCHETYPES` には入れない (仲間・診断・カードなど職の一覧を使う所には出さない)。
 * 主人公の職を扱う所だけが `HeroClass` を受ける。
 */
import { ARCHETYPES, type Archetype, type StatArray } from './types.js';

export const NOVICE_ID = 'novice' as const;
/** 画面に出す職の名前。 */
export const NOVICE_NAME = '見習い';

/** 主人公の職。診断があればその職、無ければ見習い。 */
export type HeroClass = Archetype | typeof NOVICE_ID;

/** 見習いの素のステータス [atk, def, agi, int, luk] (合計 79。職は 100)。
 *  dev の敵・tier1・ひとり・装備なしで Lv3 が 6 割ほど勝つ強さ。Lv2 からは どの職よりも弱い。
 *  ふたばの最初の戦い (Lv1・ナイフ + ぬののふく) は 9 割ほど勝てる (壁にしない)。scripts/sim-novice.ts で測る。 */
export const NOVICE_STATS: StatArray = [21, 18, 16, 10, 14];
/** 見習いの たいりょく (職は 18〜45)。HP を上げて最初の戦いを壁にしない (こうげきは上げない)。 */
export const NOVICE_VIT = 33;

export function isNovice(c: string | null | undefined): c is typeof NOVICE_ID {
  return c === NOVICE_ID;
}

/**
 * 診断のレコードから主人公の職を決める。**edge (戦闘の権威) と web (表示) が同じ規則を使う**。
 * 職があり、素ステがあり、実在する職なら その職。そうでなければ見習い。
 */
export function heroClassOf(analysis: { archetype?: unknown; rpgStats?: unknown } | null | undefined): HeroClass {
  const a = analysis?.archetype;
  return typeof a === 'string' && !!analysis?.rpgStats && (ARCHETYPES as readonly string[]).includes(a) ? (a as Archetype) : NOVICE_ID;
}

/**
 * 主人公の職の累計経験値。**その職の記録がまだ無ければ、見習いの経験値を引き継ぐ**
 * (診断した最初の職は見習いのレベルから始まる)。いちど職の記録ができたら、その職の値だけを使う。
 * 戦闘・投稿の経験値を足すときも、この値に足す (でないと最初の加算で引き継ぎが消える)。
 */
export function heroJobXpOf(jobXp: Readonly<Record<string, number>> | null | undefined, heroClass: string): number {
  const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
  const own = jobXp?.[heroClass];
  if (ok(own) || (jobXp && heroClass in jobXp)) return ok(own) ? own : 0;
  const novice = jobXp?.[NOVICE_ID];
  return ok(novice) ? novice : 0;
}
