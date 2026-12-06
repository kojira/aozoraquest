/**
 * **冒険者ランク** (D-RANK-001・D-RANK-002)。ギルドで報告した依頼の数と、戦闘で勝った回数で上がり、つれていける人数を決める。
 *
 * - 数える依頼は「ギルドの依頼」だけ: 依頼主がギルドの受付 (guildReception) で、個人の頼みごと (personal) でないもの。
 *   本編・寄り道・受付の個人の頼みごとは数えない (オーナー「ギルドの依頼をこなしたタイミングでランク上がる方がしぜん」)。
 * - 勝った回数も要る (D-RANK-002。たたかわない依頼だけで上がらないように)。数えるのは edge (GameState.battleWins)。
 * - ランクが上がるのは **ギルドの依頼を報告したとき** だけ (rankAfterGuildReport)。edge が GameState.adventurerRank に書き、下げない。
 *   人数・表示は書いてあるランクを読む。のこり (あと N 依頼・あと N 勝) は その場で数える。
 * - しきいは ADVENTURER_RANKS の 1 か所だけ。人数 (主人公を含む) はランクと同じ数で、PARTY_SIZE_MAX で止まる
 *   (それより上のランクは呼び名だけ)。
 * - 権威は edge。web は同じ関数で表示する。
 */
import { gameQuestById } from './quest-data.js';
import { allNpcs } from './npc-data.js';

export interface AdventurerRankDef {
  rank: number;
  /** このランクになるのに要る、報告したギルドの依頼の数。 */
  guildQuests: number;
  /** このランクになるのに要る、戦闘で勝った回数 (D-RANK-002)。 */
  battleWins: number;
  /** 呼び名 (つよさ・受付に出す)。 */
  title: string;
}

/** ランクのしきい。ランク 2〜4 で なかまの枠が 1 つずつ ひらく。本編の道の街のギルドの依頼を全部こなすと
 *  ふたば 4・ほむら 9・こだま 14・どんぐり 18・かすみ 22・いしだたみ 27 件なので、2 は ふたば、3 は こだま (7 割で こだまの終わり)、
 *  4 は いしだたみのあたり (8 割で いしだたみの終わり)。5・6 は呼び名だけ (6 は寄り道の街の依頼も要る)。
 *  勝ち (D-RANK-002) は、ふたばの討伐の依頼 (3 体) と道中で 5、tier1 の街を進みながら おすすめ Lv3 を越えるあたりで 40、
 *  いしだたみまでで 120。依頼より先に そろう目安で、たたかわずに上がることだけを ふさぐ。 */
export const ADVENTURER_RANKS: readonly AdventurerRankDef[] = [
  { rank: 1, guildQuests: 0, battleWins: 0, title: 'みならい冒険者' },
  { rank: 2, guildQuests: 2, battleWins: 5, title: 'かけだし冒険者' },
  { rank: 3, guildQuests: 10, battleWins: 40, title: '一人前の冒険者' },
  { rank: 4, guildQuests: 22, battleWins: 120, title: 'うできき冒険者' },
  { rank: 5, guildQuests: 32, battleWins: 200, title: '熟練の冒険者' },
  { rank: 6, guildQuests: 46, battleWins: 300, title: 'あおぞらの勇者' },
];

/** 主人公を含めた人数の上限。 */
export const PARTY_SIZE_MAX = 4;

/** ランクを決める state の部分 (edge の GameState と同じ名前)。 */
export interface AdventurerProgress {
  questsDone?: readonly string[];
  /** 戦闘で勝った回数 (edge が数える)。 */
  battleWins?: number;
  /** 書いてあるランク (ギルドの依頼を報告したときに edge が書く)。無ければ 1。 */
  adventurerRank?: number;
}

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

/** 依頼の数と勝った回数が そろっている いちばん上のランク。 */
export function earnedAdventurerRank(questsDone: readonly string[], battleWins: number): number {
  const quests = guildQuestsDone(questsDone);
  let i = 0;
  while (i + 1 < ADVENTURER_RANKS.length && quests >= ADVENTURER_RANKS[i + 1]!.guildQuests && battleWins >= ADVENTURER_RANKS[i + 1]!.battleWins) i++;
  return ADVENTURER_RANKS[i]!.rank;
}

/** 書いてあるランク (1〜表の上まで)。 */
function storedRank(p: AdventurerProgress): number {
  const r = Math.floor(p.adventurerRank ?? 1);
  return Number.isFinite(r) ? Math.max(1, Math.min(ADVENTURER_RANKS.length, r)) : 1;
}

/** ギルドの依頼を報告したあとのランク (報告を足した state で呼ぶ)。下がらない。 */
export function rankAfterGuildReport(p: AdventurerProgress): number {
  return Math.max(storedRank(p), earnedAdventurerRank(p.questsDone ?? [], p.battleWins ?? 0));
}

export interface AdventurerRank {
  rank: number;
  title: string;
  /** 報告したギルドの依頼の数。 */
  guildQuests: number;
  /** 戦闘で勝った回数。 */
  battleWins: number;
  /** つぎのランクまで あと いくつの依頼 (そろっていれば 0、いちばん上なら null)。 */
  questsToNext: number | null;
  /** つぎのランクまで あと いくつの勝ち (同上)。 */
  winsToNext: number | null;
}

/** いまの冒険者ランク (書いてあるランク) と、つぎまでの のこり。 */
export function adventurerRank(p: AdventurerProgress): AdventurerRank {
  const rank = storedRank(p);
  const cur = ADVENTURER_RANKS[rank - 1]!;
  const next = ADVENTURER_RANKS[rank];
  const guildQuests = guildQuestsDone(p.questsDone ?? []);
  const battleWins = Math.max(0, Math.floor(p.battleWins ?? 0));
  return {
    rank, title: cur.title, guildQuests, battleWins,
    questsToNext: next ? Math.max(0, next.guildQuests - guildQuests) : null,
    winsToNext: next ? Math.max(0, next.battleWins - battleWins) : null,
  };
}

/** ランクで つれていける人数 (主人公を含む)。 */
export function partyCapacityOfRank(rank: number): number {
  return Math.max(1, Math.min(PARTY_SIZE_MAX, rank));
}

/** 主人公を含めた、いま入れられる人数。 */
export function partyCapacity(p: AdventurerProgress): number {
  return partyCapacityOfRank(adventurerRank(p).rank);
}

/** その人数 (主人公を含む) の枠が ひらくランク。 */
export function rankForPartySize(size: number): number {
  return Math.max(1, Math.min(PARTY_SIZE_MAX, size));
}

/** 「冒険者ランク 2（つぎまで あと 3 依頼・あと 20 勝）」。両方そろっていれば「つぎの 報告で ランクアップ」。 */
export function adventurerRankLine(r: AdventurerRank): string {
  if (r.questsToNext === null || r.winsToNext === null) return `冒険者ランク ${r.rank}`;
  const left = [r.questsToNext > 0 ? `あと ${r.questsToNext} 依頼` : '', r.winsToNext > 0 ? `あと ${r.winsToNext} 勝` : ''].filter(Boolean).join('・');
  return `冒険者ランク ${r.rank}（${left ? `つぎまで ${left}` : 'つぎの 報告で ランクアップ'}）`;
}
