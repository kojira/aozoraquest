/**
 * テスト用: 冒険者ランクを決める ギルドの依頼 (D-RANK-001)。受付 guildId の依頼を ADVENTURER_RANKS の
 * いちばん上のしきいまで作る。setNpcs に受付 (guildReception) を入れてから setGameQuests(guildQuests(id)) で使う。
 * **テストだけが import する** (画面のコードからは使わない)。
 */
import { ADVENTURER_RANKS, type GameQuestDef } from '@aozoraquest/core';

export const guildQuests = (guildId: string): GameQuestDef[] => Array.from({ length: ADVENTURER_RANKS.at(-1)!.guildQuests }, (_, i) => ({
  id: `gq-${i}`, title: `ギルドの依頼${i}`, npcId: guildId, intro: ['たのむ'], done: ['ありがとう'], objective: { kind: 'collect', itemId: 'herb', count: 1 },
}));

/** その冒険者ランクになる questsDone。 */
export const rankDone = (rank: number): string[] => Array.from({ length: ADVENTURER_RANKS[rank - 1]!.guildQuests }, (_, i) => `gq-${i}`);
