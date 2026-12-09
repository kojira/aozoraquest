/**
 * テスト用: 冒険者ランクを決める ギルドの依頼 (D-RANK-001・D-RANK-002)。受付 guildId の依頼を ADVENTURER_RANKS の
 * いちばん上のしきいまで作る。setNpcs に受付 (guildReception) を入れてから setGameQuests(guildQuests(id)) で使う。
 * **テストだけが import する** (画面のコードからは使わない)。
 */
import { ADVENTURER_RANKS, type AdventurerProgress, type GameQuestDef } from '@aozoraquest/core';

export const guildQuests = (guildId: string): GameQuestDef[] => Array.from({ length: ADVENTURER_RANKS.at(-1)!.guildQuests }, (_, i) => ({
  id: `gq-${i}`, title: `ギルドの依頼${i}`, npcId: guildId, intro: ['たのむ'], done: ['ありがとう'], objective: { kind: 'collect', itemId: 'herb', count: 1 },
}));

/** その冒険者ランクの state の部分: 依頼と勝ちが しきいどおりで、ランクも書いてある (D-RANK-002)。 */
export const rankState = (rank: number): Required<AdventurerProgress> & { questsDone: string[] } => ({
  questsDone: Array.from({ length: ADVENTURER_RANKS[rank - 1]!.guildQuests }, (_, i) => `gq-${i}`), battleWins: ADVENTURER_RANKS[rank - 1]!.battleWins, adventurerRank: rank,
});
