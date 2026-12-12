import { bondHearts, BOND_TUNING } from '@aozoraquest/core';

/** 仲間との きずな の見せ方 (D-PARTY-004)。♥ の数は core の bondHearts。 */

/** ♥♥♡ (いまの ♥ を塗り、残りは ♡)。 */
export function heartsText(bond: number | undefined): string {
  const n = bondHearts(bond);
  return '♥'.repeat(n) + '♡'.repeat(BOND_TUNING.hearts.length - n);
}

/** ♥ の数から ♥♥♡ (応答の hearts 用)。 */
export const heartsOf = (hearts: number): string => '♥'.repeat(hearts) + '♡'.repeat(Math.max(0, BOND_TUNING.hearts.length - hearts));

/** 「きずな 72／150（つぎの ♥ まで 78）」。上限なら つぎ は出さない。 */
export function bondDetailText(bond: number | undefined): string {
  const b = Math.max(0, Math.min(BOND_TUNING.max, bond ?? 0));
  const next = BOND_TUNING.hearts.find((h) => h > b);
  return `きずな ${b}／${BOND_TUNING.max}${next !== undefined ? `（つぎの ♥ まで ${next - b}）` : ''}`;
}

/** ♥2・♥3 になったときだけ足す 1 行 (さくせん・めいれい が使えるようになったことを、ゲームの中で教える。D-DEVPLAY-BUGS-002 L-03)。
 *  ♥ は減らないので、同じ仲間には それぞれ 1 回だけ出る (はずして入れなおすと 0 から)。 */
const UNLOCK_LINES: Readonly<Record<number, (name: string) => string>> = {
  2: (name) => `${name}が、あなたの声に耳をかたむけるようになった。（つよさの「さくせん」で、${name}の戦い方をえらべる）`,
  3: (name) => `${name}が、あなたの指示を待つようになった。（さくせんで「めいれいさせろ」をえらぶと、戦いで${name}に一手ずつ指示できる）`,
};

/** ♥ が増えたときの 1 行 (戦闘・クエスト報告・フィールドの回復で同じ文)。♥2・♥3 では できるようになったことも 1 行。 */
export function bondUpLines(ups: ReadonlyArray<{ name: string; hearts: number }> | undefined): string[] {
  return (ups ?? []).flatMap((u) => {
    const unlock = UNLOCK_LINES[u.hearts];
    return [`${u.name}との きずなが ふかまった！（${heartsOf(u.hearts)}）`, ...(unlock ? [unlock(u.name)] : [])];
  });
}

/** つよさの「さくせん」の欄: まだ選べないときの 1 行 (欄を空にしない。D-DEVPLAY-BUGS-002 L-03)。 */
export const TACTIC_LOCKED_TEXT = 'きずな♥2でえらべる（♥3で「めいれいさせろ」も）';
