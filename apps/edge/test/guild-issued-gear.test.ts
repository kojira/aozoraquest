/**
 * ギルドの貸し出し (D-T2HUB-001) の edge 権威。
 * - 帯 3 の tier1 と tier2 のギルドで入れた人は、ギルドの段の 武器と胴 を借りて来る (party.issued)。ふたば・ほむら (段 0) は貸さない
 * - 貸し出しは もちもの (pieces) に入らない = うれない・きたえられない。戦闘では 自分の品が無い部位に着る
 * - 仲間がその部位に 自分の品を着たら、貸し出しは返す (消える。もちものに戻らない)。はずしても消える
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { guildIssuedGear, playerCombatant, setInteriors, setMonsterOverrides, setNpcs, setStory, storyBattleById, xpForAllyLevel, type MonsterDef, type PartyRecruit, type RecruitCandidate, setGameQuests } from '@aozoraquest/core';
import { TEST_MONSTERS } from '../../../packages/core/src/__tests__/helpers/monster-fixture';
import { sealEncounter } from '../src/battle-resolver';
import { handlePartyGear } from '../src/party-gear';
import { handlePartyCandidates, handlePartySet, partyWith } from '../src/party-route';
import { GUILD_QUESTS, GS, guildRoom, makeEnv, near, NOW, pds, RECEPTION, rankState, USER } from './support/party-env';

const mon = (id: string, over: Partial<MonsterDef> = {}): MonsterDef => ({ id, name: id, species: 'slime', level: 1, tier: 1, stats: [7, 5, 6, 2, 4], hp: 5, drops: [], intro: 'て。', ...over });
const MONS = [mon('a'), mon('b'), mon('c'), mon('wall', { storyOnly: true, tier: 2, hp: 9999, stats: [0, 999, 1, 1, 1] })];
const CAND: RecruitCandidate = { id: 'g:2026-12-10:g-bluesky:0:0', name: 'ユキノ', archetype: 'guardian', star: 1, level: 10, minLevel: 1, line: 'よろしく。' };
const YUKINO: PartyRecruit = { id: CAND.id, name: 'ユキノ', archetype: 'guardian', star: 1, minLevel: 1, line: 'よろしく。', xp: xpForAllyLevel('guardian', 10) };
const LENT = guildIssuedGear('guardian', 2);
const NS = 'app.aozoraquest';
const SWORD = 'wp-travel-sword';

describe('ギルドの貸し出し (D-T2HUB-001)', () => {
  const orig = globalThis.fetch;
  beforeAll(() => {
    setMonsterOverrides(MONS);
    setInteriors([guildRoom()], []);
    setNpcs([RECEPTION]);
    setGameQuests(GUILD_QUESTS);
    setStory({ battles: [{ id: 'b-wall', monsterId: 'wall', count: 1, winFlag: 'beat-wall' }] });
  });
  afterAll(() => { setGameQuests(null); setStory(null); setNpcs(null); setInteriors(null, null); setMonsterOverrides(TEST_MONSTERS); });
  afterEach(() => { globalThis.fetch = orig; });

  it('入れた人に ギルドの段の 武器と胴 を貸す (もちものは増えない)。段 0 のギルドは貸さない', () => {
    expect(Object.keys(LENT).sort()).toEqual(['armor', 'weapon']);
    const cur = GS({ ...rankState(2) });
    const lent = partyWith(cur, [CAND.id], 'warrior', [CAND], '2026-12-10', undefined, 2);
    expect(lent.party!.issued).toEqual({ [CAND.id]: LENT });
    expect(lent.pieces ?? []).toEqual([]);
    const none = partyWith(cur, [CAND.id], 'warrior', [CAND], '2026-12-10', undefined, 0);
    expect(none.party!.issued).toBeUndefined();
  });

  it('はずすと 貸し出しも消える', () => {
    const cur = GS({ ...rankState(2), party: { ids: [YUKINO.id], members: [YUKINO], issued: { [YUKINO.id]: LENT } } });
    expect(partyWith(cur, [], 'warrior', [], '2026-12-10').party?.issued).toBeUndefined();
  });

  it('戦闘では 自分の品が無い部位に 貸し出しを着る', async () => {
    const env = await makeEnv();
    const m = pds(GS({ ...rankState(2), party: { ids: [YUKINO.id], members: [YUKINO], issued: { [YUKINO.id]: LENT } } }));
    globalThis.fetch = m.fn;
    const enc = await sealEncounter(env, USER, m.gs(), 10, 10, 1, NOW, undefined, undefined, undefined, storyBattleById('b-wall'));
    const lent = playerCombatant('guardian', 10, 1, 'ユキノ', undefined, undefined, LENT);
    expect(enc.state.allies![1]!.atk).toBe(lent.atk);
    expect(enc.state.allies![1]!.def).toBe(lent.def);
  });

  it('自分の品を 武器に着ると 武器の貸し出しは返す (消える)。胴の貸し出しは残る。もちものは減らない', async () => {
    const env = await makeEnv();
    const pieces = [{ rkey: 'p1', itemId: SWORD, level: 0 }];
    const m = pds(GS({ ...rankState(2), pieces, party: { ids: [YUKINO.id], members: [YUKINO], issued: { [YUKINO.id]: LENT } } }));
    globalThis.fetch = m.fn;
    await handlePartyGear(env, USER, YUKINO.id, { weapon: { id: SWORD, level: 0 } }, NOW, NS);
    expect(m.gs().party!.issued).toEqual({ [YUKINO.id]: { armor: LENT.armor } });
    expect(m.gs().pieces).toEqual(pieces);
    // はずしても 返した武器は戻らない
    await handlePartyGear(env, USER, YUKINO.id, {}, NOW, NS);
    expect(m.gs().party!.issued).toEqual({ [YUKINO.id]: { armor: LENT.armor } });
  });

  it('受付の街が分からないギルド (テストの部屋) では貸さない (POST /api/party)', async () => {
    const env = await makeEnv();
    const m = pds(GS({ ...rankState(2) }));
    globalThis.fetch = m.fn;
    const { candidates } = await handlePartyCandidates(env, USER, 'g-bluesky', near(env), NOW);
    await handlePartySet(env, USER, 'g-bluesky', [candidates[0]!.id], near(env), NOW);
    expect(m.gs().party!.ids).toEqual([candidates[0]!.id]);
    expect(m.gs().party!.issued).toBeUndefined();
  });
});
