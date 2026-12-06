/**
 * 冒険者ランク (D-RANK-002) の edge 権威。
 * - 戦闘に勝つと battleWins が +1 (負け・にげるは 0)。ランクは勝っても上がらない
 * - ランクが上がるのは ギルドの依頼を報告したときだけ。依頼の数と勝った回数の両方を見る
 * - たたかわずに (勝ち 0) ギルドの依頼を 2 つ報告しても ランク 1 のまま (なかまを つれて いけない)
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ADVENTURER_RANKS, partyCapacity, setGameQuests, setInteriors, setMonsterOverrides, setNpcs, setStory, storyBattleById, type MonsterDef } from '@aozoraquest/core';
import { TEST_MONSTERS } from '../../../packages/core/src/__tests__/helpers/monster-fixture';
import { handleTurn, sealEncounter, type ResolverEnv } from '../src/battle-resolver';
import { handleQuestComplete } from '../src/game-quest';
import { handlePartySet } from '../src/party-route';
import { GUILD_QUESTS, GS, guildRoom, makeEnv, near, NOW, pds, RECEPTION, USER } from './support/party-env';

const mon = (id: string, over: Partial<MonsterDef> = {}): MonsterDef => ({ id, name: id, species: 'slime', level: 1, tier: 1, stats: [7, 5, 6, 2, 4], hp: 5, drops: [], intro: 'て。', ...over });
const MONS = [mon('a'), mon('b'), mon('c'),
  mon('weak', { storyOnly: true, tier: 2, hp: 1, stats: [1, 1, 1, 1, 1] }),
  mon('brute', { storyOnly: true, tier: 3, level: 99, hp: 9999, stats: [999, 999, 999, 1, 1] })];
const RANK2 = ADVENTURER_RANKS[1]!;
const done = (n: number) => GUILD_QUESTS.slice(0, n).map((q) => q.id);

async function settle(env: ResolverEnv, battleId: string, command: 'attack' | 'guard') {
  for (let turn = 0; turn < 300; turn++) {
    const r = await handleTurn(env, USER, battleId, turn, command, NOW);
    if (r.outcome !== 'ongoing') return r;
  }
  throw new Error('決着しない');
}

describe('冒険者ランク (D-RANK-002)', () => {
  const orig = globalThis.fetch;
  beforeAll(() => {
    setMonsterOverrides(MONS);
    setInteriors([guildRoom()], []);
    setNpcs([RECEPTION]);
    setStory({
      battles: [{ id: 'b-weak', monsterId: 'weak', count: 1, winFlag: 'beat-weak' }, { id: 'b-brute', monsterId: 'brute', count: 1, winFlag: 'beat-brute' }],
      recruits: [{ id: 'r-1', name: 'カイト', archetype: 'warrior', guild: 'g-bluesky', line: 'よろしく。' }],
    });
    setGameQuests(GUILD_QUESTS);
  });
  afterAll(() => { setGameQuests(null); setStory(null); setNpcs(null); setInteriors(null, null); setMonsterOverrides(TEST_MONSTERS); });
  afterEach(() => { globalThis.fetch = orig; });

  async function fight(story: string, command: 'attack' | 'guard', over: Partial<ReturnType<typeof GS>> = {}) {
    const env = await makeEnv();
    const m = pds(GS(over));
    globalThis.fetch = m.fn;
    const enc = await sealEncounter(env, USER, m.gs(), 10, 10, 1, NOW, undefined, undefined, undefined, storyBattleById(story));
    return { r: await settle(env, enc.battleId, command), gs: m.gs() };
  }

  it('勝つと battleWins が +1。負けは そのまま', async () => {
    const won = await fight('b-weak', 'attack', { battleWins: 2 });
    expect(won.r.outcome).toBe('win');
    expect(won.gs.battleWins).toBe(3);
    expect(won.r.battleWins).toBe(3);
    const lost = await fight('b-brute', 'guard', { battleWins: 2 });
    expect(lost.r.outcome).toBe('lose');
    expect(lost.gs.battleWins ?? 0).toBe(2);
  });

  it('いちども勝たずに ギルドの依頼を 2 つ報告しても ランク 1 のまま。なかまは組めない', async () => {
    const env = await makeEnv();
    const m = pds(GS({ materials: { herb: 1 }, questsDone: done(RANK2.guildQuests - 1), activeQuests: [{ id: `gq-${RANK2.guildQuests - 1}`, progress: 0 }] }));
    globalThis.fetch = m.fn;
    const res = await handleQuestComplete(env, USER, `gq-${RANK2.guildQuests - 1}`, NOW);
    expect(res.adventurerRank).toBe(1);
    expect(m.gs().adventurerRank).toBe(1);
    await expect(handlePartySet(env, USER, 'g-bluesky', ['r-1'], near(env), NOW)).rejects.toMatchObject({ code: 'party_locked' });
  });

  it('5 勝目の戦闘では ランクは上がらない。つぎの ギルドの報告で ランク 2 になり、2 人で組める', async () => {
    const env = await makeEnv();
    const m = pds(GS({ materials: { herb: 1 }, questsDone: done(RANK2.guildQuests), battleWins: RANK2.battleWins - 1, adventurerRank: 1, activeQuests: [{ id: `gq-${RANK2.guildQuests}`, progress: 0 }] }));
    globalThis.fetch = m.fn;
    const enc = await sealEncounter(env, USER, m.gs(), 10, 10, 1, NOW, undefined, undefined, undefined, storyBattleById('b-weak'));
    const r = await settle(env, enc.battleId, 'attack');
    expect(r.outcome).toBe('win');
    expect(m.gs()).toMatchObject({ battleWins: RANK2.battleWins, adventurerRank: 1 });
    await expect(handlePartySet(env, USER, 'g-bluesky', ['r-1'], near(env), NOW)).rejects.toMatchObject({ code: 'party_locked' });
    const res = await handleQuestComplete(env, USER, `gq-${RANK2.guildQuests}`, NOW);
    expect(res.adventurerRank).toBe(2);
    expect(m.gs().adventurerRank).toBe(2);
    expect(partyCapacity(m.gs())).toBe(2);
  });
});
