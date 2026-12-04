/**
 * 冒険者ランク (D-RANK-001)。
 * - ギルドの受付が出す依頼 (personal でない) だけを数える。本編・寄り道・個人の頼みごとは数えない
 * - しきいは ADVENTURER_RANKS の表どおり。人数はランクと同じ数で 4 人まで
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  ADVENTURER_RANKS, adventurerRank, adventurerRankLine, guildQuestsDone, isGuildQuest, partyCapacity, partyCapacityOfRank, rankForPartySize, setGameQuests, setNpcs,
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

  it('しきいの表どおりにランクが上がり、人数はランク 2→2 人、3→3 人、4 以上→4 人', () => {
    load();
    expect(adventurerRank([])).toEqual({ rank: 1, title: ADVENTURER_RANKS[0]!.title, done: 0, toNext: ADVENTURER_RANKS[1]!.guildQuests });
    expect(partyCapacity([])).toBe(1);
    for (const [i, def] of ADVENTURER_RANKS.entries()) {
      const done = guildIds.slice(0, def.guildQuests);
      const r = adventurerRank(done);
      expect(r.rank).toBe(def.rank);
      expect(r.toNext).toBe(ADVENTURER_RANKS[i + 1] ? ADVENTURER_RANKS[i + 1]!.guildQuests - def.guildQuests : null);
      expect(partyCapacity(done)).toBe(Math.min(4, def.rank));
      if (def.guildQuests > 0) expect(adventurerRank(guildIds.slice(0, def.guildQuests - 1)).rank).toBe(def.rank - 1);
    }
    // 個人の頼みごと・本編をいくつ済ませても 1 人のまま。
    expect(partyCapacity(['p1', 'main'])).toBe(1);
  });

  it('しきいは上がっていく表で、ランク 2〜4 が なかまの枠', () => {
    for (let i = 1; i < ADVENTURER_RANKS.length; i++) expect(ADVENTURER_RANKS[i]!.guildQuests).toBeGreaterThan(ADVENTURER_RANKS[i - 1]!.guildQuests);
    expect([1, 2, 3, 4, 5, 6].map(partyCapacityOfRank)).toEqual([1, 2, 3, 4, 4, 4]);
    expect([2, 3, 4].map(rankForPartySize)).toEqual([2, 3, 4]);
  });

  it('いつも見える目安の文', () => {
    expect(adventurerRankLine({ rank: 2, title: 'かけだし冒険者', done: 5, toNext: 3 })).toBe('冒険者ランク 2（つぎまで あと 3 依頼）');
    expect(adventurerRankLine({ rank: 6, title: 'あおぞらの勇者', done: 48, toNext: null })).toBe('冒険者ランク 6');
  });
});
