/**
 * 冒険者ランクの見せ方 (D-RANK-001・D-RANK-002)。きまり (数え方・しきい・人数) は core の adventurer-rank.ts。
 * ここは画面に出す文と、なかまの枠 (入っている・空き・ランク N で ひらく) を組むだけ。
 * ランクは書いてある値 (ギルドの報告で上がる)。のこり (依頼・勝ち) は その場で数える。
 */
import { adventurerRank, adventurerRankLine, partyCapacity, PARTY_SIZE_MAX, rankForPartySize, type AdventurerProgress } from '@aozoraquest/core';

/** HUD の短い目安 (「ランク1・あと依頼1・あと5勝」)。両方そろったら「ランク1・つぎの報告で↑」。 */
export function hudRankLabel(p: AdventurerProgress): string {
  const r = adventurerRank(p);
  if (r.questsToNext === null || r.winsToNext === null) return `ランク${r.rank}`;
  const left = [r.questsToNext > 0 ? `あと依頼${r.questsToNext}` : '', r.winsToNext > 0 ? `あと${r.winsToNext}勝` : ''].filter(Boolean);
  return `ランク${r.rank}・${left.length ? left.join('・') : 'つぎの報告で↑'}`;
}

/** つよさ・受付に出す 1 行 (「冒険者ランク 2（つぎまで あと 3 依頼・あと 20 勝）」)。 */
export function rankLine(p: AdventurerProgress): string {
  return adventurerRankLine(adventurerRank(p));
}

export type PartySlot = { kind: 'filled' } | { kind: 'empty' } | { kind: 'locked'; rank: number };

/** 主人公の ほかの なかまの枠 (PARTY_SIZE_MAX - 1 こ)。members = いま入っている人数。 */
export function partySlots(p: AdventurerProgress, members: number): PartySlot[] {
  const cap = partyCapacity(p);
  return Array.from({ length: PARTY_SIZE_MAX - 1 }, (_, i): PartySlot => {
    const size = i + 2;
    if (size > cap) return { kind: 'locked', rank: rankForPartySize(size) };
    return i < members ? { kind: 'filled' } : { kind: 'empty' };
  });
}

/** 枠の文 (「ランク3で ひらく」など)。 */
export const slotText = (s: PartySlot) => (s.kind === 'locked' ? `ランク${s.rank}で ひらく` : s.kind === 'filled' ? 'なかま' : 'あき');

/** 「いまの パーティ（1/2）・ランク3で もう ひとり」。 */
export function partyCountLine(p: AdventurerProgress, members: number): string {
  const cap = partyCapacity(p) - 1;
  const more = cap + 1 < PARTY_SIZE_MAX ? `・ランク${rankForPartySize(cap + 2)}で もう ひとり` : '';
  return `いまの パーティ（${members}/${Math.max(cap, 0)}）${more}`;
}

/** ギルドの依頼を報告したあとの受付の ひとこと。上がったら「おめでとう」。依頼は そろったのに勝ちが足りなければ そう言う (D-RANK-002)。ほかは空。 */
export function rankUpLines(before: AdventurerProgress, after: AdventurerProgress): string[] {
  const a = adventurerRank(before), b = adventurerRank(after);
  if (b.rank > a.rank) {
    const grown = partyCapacity(after) > partyCapacity(before);
    return [`おめでとう！ 冒険者ランクが ${b.rank} に あがったよ。`, grown ? 'なかまを もう ひとり つれて いけるよ。' : `これからは「${b.title}」だね。`];
  }
  if (b.questsToNext === 0 && (b.winsToNext ?? 0) > 0) return [`依頼は じゅうぶん。あとは 戦いの けいけんだね（あと ${b.winsToNext} 勝）。`];
  return [];
}

/** 受付の前でないところ (届け先との話) で上がったときの地の文。上がらなければ null。 */
export function rankUpNarration(before: AdventurerProgress, after: AdventurerProgress): string | null {
  const a = adventurerRank(before), b = adventurerRank(after);
  if (b.rank <= a.rank) return null;
  return `冒険者ランクが ${b.rank} に あがった！${partyCapacity(after) > partyCapacity(before) ? ' なかまを もう ひとり つれて いける。' : ''}`;
}

/** ランク 1 で「なかまを さがす」を選んだときの受付の ひとこと (依頼と勝ちの のこり)。 */
export function partyLockedLines(p: AdventurerProgress): string[] {
  const r = adventurerRank(p);
  const left = [(r.questsToNext ?? 0) > 0 ? `ギルドの依頼を あと ${r.questsToNext} こ こなして` : '', (r.winsToNext ?? 0) > 0 ? `戦いに あと ${r.winsToNext} かい 勝って` : ''].filter(Boolean);
  return [`なかまを つれて いけるのは 冒険者ランク 2 から。${left.length ? `${left.join('、')}ね。` : 'つぎの 報告で ランクが あがるよ。'}`];
}

/** 会話の最後の行の後ろに ランクの目安を添える (受付のメニュー。行を足すと選択肢までの送りが増えるので同じ行に。rank が null なら そのまま)。 */
export function withRankOnLast<T extends { text: string }>(lines: readonly T[], rank: string | null): T[] {
  if (!rank || lines.length === 0) return [...lines];
  const last = lines[lines.length - 1]!;
  return [...lines.slice(0, -1), { ...last, text: `${last.text}　${rank}` }];
}
