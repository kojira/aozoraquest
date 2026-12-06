/**
 * 冒険者ランク (D-RANK-001・D-RANK-002)。
 * - ギルドの受付が出す依頼 (personal でない) だけを数える。本編・寄り道・個人の頼みごとは数えない
 * - しきいは ADVENTURER_RANKS の表どおりで、依頼の数と 勝った回数の 両方が要る (D-RANK-002)
 * - ランクが上がるのは ギルドの依頼を報告したときだけ (rankAfterGuildReport)。人数・表示は 書いてあるランクを読む
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  ADVENTURER_RANKS, adventurerRank, adventurerRankLine, earnedAdventurerRank, guildQuestsDone, isGuildQuest, partyCapacity, partyCapacityOfRank, rankAfterGuildReport, rankForPartySize, setGameQuests, setNpcs,
  type GameQuestDef, type NpcDef,
} from '../index.js';

const GUILD: NpcDef = { id: 'g-bluesky', name: 'うけつけ', x: 1, y: 1, lines: ['ようこそ'], guildReception: true };
const VILLAGER: NpcDef = { id: 'villager', name: 'むらびと', x: 3, y: 3, lines: ['やあ'] };
const q = (id: string, npcId: string, personal?: true): GameQuestDef => ({ id, title: id, npcId, intro: ['たのむ'], done: ['ありがとう'], objective: { kind: 'collect', itemId: 'herb', count: 1 }, ...(personal ? { personal } : {}) });
const guildIds = Array.from({ length: 50 }, (_, i) => `g${i}`);

describe('冒険者ランク', () => {
  afterEach(() => { setGameQuests(null); setNpcs(null); });
  const load = () => {
    setNpcs([GUILD, VILLAGER]);
    setGameQuests([...guildIds.map((id) => q(id, GUILD.id)), q('p1', GUILD.id, true), q('main', VILLAGER.id)]);
  };

  it('ギルドの依頼だけを数える (個人の頼みごと・村人の依頼・知らない id・重複は数えない)', () => {
    load();
    expect(isGuildQuest('g0')).toBe(true);
    expect(isGuildQuest('p1')).toBe(false);
    expect(isGuildQuest('main')).toBe(false);
    expect(isGuildQuest('gone')).toBe(false);
    expect(guildQuestsDone(['g0', 'p1', 'main', 'gone', 'g0', 'g1'])).toBe(2);
  });

  it('いちども勝っていなければ、ギルドの依頼を 2 つ こなしても ランク 1 のまま (D-RANK-002)', () => {
    load();
    expect(earnedAdventurerRank(guildIds.slice(0, 2), 0)).toBe(1);
    expect(rankAfterGuildReport({ questsDone: guildIds.slice(0, 2), battleWins: 0, adventurerRank: 1 })).toBe(1);
    expect(rankAfterGuildReport({ questsDone: guildIds.slice(0, 2) })).toBe(1);
  });

  it('依頼 2 つと 5 勝で ランク 2', () => {
    load();
    expect(ADVENTURER_RANKS[1]).toMatchObject({ rank: 2, guildQuests: 2, battleWins: 5 });
    expect(earnedAdventurerRank(guildIds.slice(0, 2), 5)).toBe(2);
    expect(earnedAdventurerRank(guildIds.slice(0, 2), 4)).toBe(1);
    expect(earnedAdventurerRank(guildIds.slice(0, 1), 5)).toBe(1);
    expect(rankAfterGuildReport({ questsDone: guildIds.slice(0, 2), battleWins: 5, adventurerRank: 1 })).toBe(2);
  });

  it('しきいの表どおり、依頼と勝ちが そろったところでランクが決まる。人数はランク 2→2 人、3→3 人、4 以上→4 人', () => {
    load();
    for (const def of ADVENTURER_RANKS) {
      const done = guildIds.slice(0, def.guildQuests);
      expect(earnedAdventurerRank(done, def.battleWins)).toBe(def.rank);
      expect(partyCapacity({ adventurerRank: def.rank })).toBe(Math.min(4, def.rank));
      if (def.rank > 1) {
        expect(earnedAdventurerRank(guildIds.slice(0, def.guildQuests - 1), def.battleWins)).toBe(def.rank - 1);
        expect(earnedAdventurerRank(done, def.battleWins - 1)).toBe(def.rank - 1);
      }
    }
    // 個人の頼みごと・本編をいくつ済ませても、いくら勝っても 1 人のまま。
    expect(earnedAdventurerRank(['p1', 'main'], 999)).toBe(1);
  });

  it('ランクは書いてある値を読む (勝ちが そろっても 報告するまで上がらない)。報告のときに上がり、下がらない', () => {
    load();
    const ready = { questsDone: guildIds.slice(0, 2), battleWins: 5, adventurerRank: 1 };
    expect(adventurerRank(ready).rank).toBe(1);
    expect(partyCapacity(ready)).toBe(1);
    expect(rankAfterGuildReport(ready)).toBe(2);
    // 書いてあるランクより 数が少なくても (前の きまりで上がった) 下げない。
    expect(rankAfterGuildReport({ questsDone: [], battleWins: 0, adventurerRank: 3 })).toBe(3);
    // 書いていない (新しい state) はランク 1。
    expect(adventurerRank({ questsDone: guildIds.slice(0, 10), battleWins: 99 }).rank).toBe(1);
  });

  it('つぎのランクまでの のこりを 依頼と勝ちの 2 つで出す', () => {
    load();
    expect(adventurerRank({ questsDone: guildIds.slice(0, 1), battleWins: 0, adventurerRank: 1 })).toEqual({
      rank: 1, title: ADVENTURER_RANKS[0]!.title, guildQuests: 1, battleWins: 0, questsToNext: 1, winsToNext: 5,
    });
    // 片方が先に そろったら 0。いちばん上なら null。
    expect(adventurerRank({ questsDone: guildIds.slice(0, 3), battleWins: 2, adventurerRank: 1 })).toMatchObject({ questsToNext: 0, winsToNext: 3 });
    expect(adventurerRank({ questsDone: [], adventurerRank: ADVENTURER_RANKS.length })).toMatchObject({ questsToNext: null, winsToNext: null });
  });

  it('しきいは どちらも上がっていく表で、ランク 2〜4 が なかまの枠', () => {
    for (let i = 1; i < ADVENTURER_RANKS.length; i++) {
      expect(ADVENTURER_RANKS[i]!.guildQuests).toBeGreaterThan(ADVENTURER_RANKS[i - 1]!.guildQuests);
      expect(ADVENTURER_RANKS[i]!.battleWins).toBeGreaterThan(ADVENTURER_RANKS[i - 1]!.battleWins);
    }
    expect([1, 2, 3, 4, 5, 6].map(partyCapacityOfRank)).toEqual([1, 2, 3, 4, 4, 4]);
    expect([2, 3, 4].map(rankForPartySize)).toEqual([2, 3, 4]);
  });

  it('いつも見える目安の文 (依頼と勝ちの のこり。両方そろったら つぎの報告で上がる)', () => {
    const r = { rank: 2, title: 'かけだし冒険者', guildQuests: 5, battleWins: 20 };
    expect(adventurerRankLine({ ...r, questsToNext: 3, winsToNext: 20 })).toBe('冒険者ランク 2（つぎまで あと 3 依頼・あと 20 勝）');
    expect(adventurerRankLine({ ...r, questsToNext: 0, winsToNext: 20 })).toBe('冒険者ランク 2（つぎまで あと 20 勝）');
    expect(adventurerRankLine({ ...r, questsToNext: 3, winsToNext: 0 })).toBe('冒険者ランク 2（つぎまで あと 3 依頼）');
    expect(adventurerRankLine({ ...r, questsToNext: 0, winsToNext: 0 })).toBe('冒険者ランク 2（つぎの 報告で ランクアップ）');
    expect(adventurerRankLine({ ...r, rank: 6, questsToNext: null, winsToNext: null })).toBe('冒険者ランク 6');
  });
});
