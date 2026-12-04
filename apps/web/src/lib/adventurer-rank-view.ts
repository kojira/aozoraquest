/**
 * 冒険者ランクの見せ方 (D-RANK-001)。きまり (数え方・しきい・人数) は core の adventurer-rank.ts。
 * ここは画面に出す文と、なかまの枠 (入っている・空き・ランク N で ひらく) を組むだけ。
 */
import { adventurerRank, adventurerRankLine, partyCapacity, PARTY_SIZE_MAX, rankForPartySize } from '@aozoraquest/core';

/** HUD の短い目安 (「ランク2・あと3」)。 */
export function hudRankLabel(questsDone: readonly string[]): string {
  const r = adventurerRank(questsDone);
  return `ランク${r.rank}${r.toNext === null ? '' : `・あと${r.toNext}`}`;
}

/** つよさ・受付に出す 1 行 (「冒険者ランク 2（つぎまで あと 3 依頼）」)。 */
export function rankLine(questsDone: readonly string[]): string {
  return adventurerRankLine(adventurerRank(questsDone));
}

export type PartySlot = { kind: 'filled' } | { kind: 'empty' } | { kind: 'locked'; rank: number };

/** 主人公の ほかの なかまの枠 (PARTY_SIZE_MAX - 1 こ)。members = いま入っている人数。 */
export function partySlots(questsDone: readonly string[], members: number): PartySlot[] {
  const cap = partyCapacity(questsDone);
  return Array.from({ length: PARTY_SIZE_MAX - 1 }, (_, i): PartySlot => {
    const size = i + 2;
    if (size > cap) return { kind: 'locked', rank: rankForPartySize(size) };
    return i < members ? { kind: 'filled' } : { kind: 'empty' };
  });
}

/** 枠の文 (「ランク3で ひらく」など)。 */
export const slotText = (s: PartySlot) => (s.kind === 'locked' ? `ランク${s.rank}で ひらく` : s.kind === 'filled' ? 'なかま' : 'あき');

/** 「いまの パーティ（1/2）・ランク3で もう ひとり」。 */
export function partyCountLine(questsDone: readonly string[], members: number): string {
  const cap = partyCapacity(questsDone) - 1;
  const more = cap + 1 < PARTY_SIZE_MAX ? `・ランク${rankForPartySize(cap + 2)}で もう ひとり` : '';
  return `いまの パーティ（${members}/${Math.max(cap, 0)}）${more}`;
}

/** ギルドの依頼を報告して ランクが上がったときの受付の ひとこと。上がらなければ空。 */
export function rankUpLines(before: readonly string[], after: readonly string[]): string[] {
  const a = adventurerRank(before), b = adventurerRank(after);
  if (b.rank <= a.rank) return [];
  const grown = partyCapacity(after) > partyCapacity(before);
  return [`おめでとう！ 冒険者ランクが ${b.rank} に あがったよ。`, grown ? 'なかまを もう ひとり つれて いけるよ。' : `これからは「${b.title}」だね。`];
}

/** 受付の前でないところ (届け先との話) で上がったときの地の文。上がらなければ null。 */
export function rankUpNarration(before: readonly string[], after: readonly string[]): string | null {
  const a = adventurerRank(before), b = adventurerRank(after);
  if (b.rank <= a.rank) return null;
  return `冒険者ランクが ${b.rank} に あがった！${partyCapacity(after) > partyCapacity(before) ? ' なかまを もう ひとり つれて いける。' : ''}`;
}

/** ランク 1 で「なかまを さがす」を選んだときの受付の ひとこと。 */
export function partyLockedLines(questsDone: readonly string[]): string[] {
  const r = adventurerRank(questsDone);
  return [`なかまを つれて いけるのは 冒険者ランク 2 から。ギルドの依頼を あと ${r.toNext ?? 0} こ こなしてね。`];
}

/** 会話の最後の行の後ろに ランクの目安を添える (受付のメニュー。行を足すと選択肢までの送りが増えるので同じ行に。rank が null なら そのまま)。 */
export function withRankOnLast<T extends { text: string }>(lines: readonly T[], rank: string | null): T[] {
  if (!rank || lines.length === 0) return [...lines];
  const last = lines[lines.length - 1]!;
  return [...lines.slice(0, -1), { ...last, text: `${last.text}　${rank}` }];
}
