/**
 * **冒険者ランク** (D-RANK-001)。ギルドで受けて報告した依頼の数で上がり、つれていける人数を決める。
 *
 * - 数えるのは「ギルドの依頼」だけ: 依頼主がギルドの受付 (guildReception) で、個人の頼みごと (personal) でないもの。
 *   本編・寄り道・受付の個人の頼みごとは数えない (オーナー「ギルドの依頼をこなしたタイミングでランク上がる方がしぜん」)。
 * - しきいは ADVENTURER_RANKS の 1 か所だけ。人数 (主人公を含む) はランクと同じ数で、PARTY_SIZE_MAX で止まる
 *   (それより上のランクは呼び名だけ)。
 * - 権威は edge (questsDone から毎回数えなおす。保存しない)。web は同じ関数で表示する。
 */
import { gameQuestById } from './quest-data.js';
import { allNpcs } from './npc-data.js';

export interface AdventurerRankDef {
  rank: number;
  /** このランクになるのに要る、報告したギルドの依頼の数。 */
  guildQuests: number;
  /** 呼び名 (つよさ・受付に出す)。 */
  title: string;
}

/** ランクのしきい。ランク 2〜4 で なかまの枠が 1 つずつ ひらく。本編の道の街のギルドの依頼を全部こなすと
 *  ふたば 4・ほむら 9・こだま 14・どんぐり 18・かすみ 22・いしだたみ 27 件なので、2 は ふたば、3 は こだま (7 割で こだまの終わり)、
 *  4 は いしだたみのあたり (8 割で いしだたみの終わり)。5・6 は呼び名だけ (6 は寄り道の街の依頼も要る)。 */
export const ADVENTURER_RANKS: readonly AdventurerRankDef[] = [
  { rank: 1, guildQuests: 0, title: 'みならい冒険者' },
  { rank: 2, guildQuests: 2, title: 'かけだし冒険者' },
  { rank: 3, guildQuests: 10, title: '一人前の冒険者' },
  { rank: 4, guildQuests: 22, title: 'うできき冒険者' },
  { rank: 5, guildQuests: 32, title: '熟練の冒険者' },
  { rank: 6, guildQuests: 46, title: 'あおぞらの勇者' },
];

/** 主人公を含めた人数の上限。 */
export const PARTY_SIZE_MAX = 4;

/** その依頼がギルドの依頼 (ランクに数える) か。依頼主がギルドの受付で、個人の頼みごとでないもの。 */
export function isGuildQuest(questId: string): boolean {
  const q = gameQuestById(questId);
  if (!q || q.personal) return false;
  return allNpcs().some((n) => n.id === q.npcId && n.guildReception === true);
}

/** 報告したギルドの依頼の数。 */
export function guildQuestsDone(questsDone: readonly string[]): number {
  return new Set(questsDone.filter(isGuildQuest)).size;
}

export interface AdventurerRank {
  rank: number;
  title: string;
  /** 報告したギルドの依頼の数。 */
  done: number;
  /** つぎのランクまで あと いくつ (いちばん上なら null)。 */
  toNext: number | null;
}

/** いまの冒険者ランク。 */
export function adventurerRank(questsDone: readonly string[]): AdventurerRank {
  const done = guildQuestsDone(questsDone);
  let i = 0;
  while (i + 1 < ADVENTURER_RANKS.length && done >= ADVENTURER_RANKS[i + 1]!.guildQuests) i++;
  const cur = ADVENTURER_RANKS[i]!;
  const next = ADVENTURER_RANKS[i + 1];
  return { rank: cur.rank, title: cur.title, done, toNext: next ? next.guildQuests - done : null };
}

/** ランクで つれていける人数 (主人公を含む)。 */
export function partyCapacityOfRank(rank: number): number {
  return Math.max(1, Math.min(PARTY_SIZE_MAX, rank));
}

/** 主人公を含めた、いま入れられる人数。 */
export function partyCapacity(questsDone: readonly string[]): number {
  return partyCapacityOfRank(adventurerRank(questsDone).rank);
}

/** その人数 (主人公を含む) の枠が ひらくランク。 */
export function rankForPartySize(size: number): number {
  return Math.max(1, Math.min(PARTY_SIZE_MAX, size));
}

/** 「冒険者ランク 2（つぎまで あと 3 依頼）」。 */
export function adventurerRankLine(r: AdventurerRank): string {
  return `冒険者ランク ${r.rank}${r.toNext === null ? '' : `（つぎまで あと ${r.toNext} 依頼）`}`;
}
