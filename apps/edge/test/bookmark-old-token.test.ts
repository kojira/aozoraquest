/**
 * 節目に移った後の、前の場所の署名 (#368)。署名は 10 分有効なままなので、前の場所で動くことはできる (受け入れた)。
 * ここで確かめるのは「起きてはいけないこと」: 条件は今の状態で見る・控えに触れない。データはすべて作り物。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setGameQuests, setMonsterOverrides, setNpcs, setStory, worldOverlay, type BookmarkDef } from '@aozoraquest/core';
import { TEST_MONSTERS } from '../../../packages/core/src/__tests__/helpers/monster-fixture';
import { applyBookmark, restoreBookmark } from '../src/bookmark';
import { handleSearch } from '../src/field-search';
import { handleQuestComplete } from '../src/game-quest';
import { handleQuestAcceptWithBattle, handleStoryBattle } from '../src/story-battle';
import { rkeyForDid } from '../src/game-state';
import { signPosition } from '../src/world-token';
import { DID, GS, makeEnv, NOW, seedGs, serverPds } from './support/market-env';

const NS = 'app.aozoraquest.dev';
const BACKUP = `${NS}.bookmarkBackup/${rkeyForDid(DID)}`;
const town = worldOverlay().towns[0]!;
const OLD = { mapId: 'test-cave', x: 4, y: 7 };
const bm: BookmarkDef = {
  id: 'test-a', name: 'テスト', description: 'ためし', level: 3, gearGrade: 1, allies: [], flags: [], questsDone: [], activeQuests: [], keyItems: {}, openedSpots: [],
  position: { x: town.x, y: town.y }, lastTown: { x: town.x, y: town.y }, adventurerRank: 1, bond: 0, battleWins: 0, power: 0, items: {},
};
/** 移る前は条件がすべてそろっていた人。 */
const before = GS({ ...OLD, flags: ['heard'], materials: { 'sky-dew': 1 }, activeQuests: [{ id: 'q-talk', progress: 0 }] });

describe('節目に移った後の、前の場所の署名', () => {
  const orig = globalThis.fetch;
  let env: Awaited<ReturnType<typeof makeEnv>>;
  let pds: ReturnType<typeof serverPds>;
  let old: string;
  beforeEach(async () => {
    env = await makeEnv();
    pds = serverPds(seedGs(before));
    globalThis.fetch = pds.fn;
    old = signPosition(env, { did: DID, ...OLD, counter: 1, iat: NOW });
    setNpcs([{ id: 'n', name: 'ひと', mapId: OLD.mapId, x: 5, y: 7, lines: ['やあ'], altLines: [
      { flags: ['heard'], lines: ['いざ'], battle: 'b-flag' },
      { items: [{ itemId: 'sky-dew', count: 1 }], lines: ['いざ'], battle: 'b-item' },
    ] } as never]);
    setStory({
      battles: [{ id: 'b-flag', monsterId: 'sky-slime', count: 1, winFlag: 'won-a' }, { id: 'b-item', monsterId: 'sky-slime', count: 1, winFlag: 'won-b' }],
      placedItems: [{ id: 'pi', ...OLD, itemId: 'herb', count: 2, flag: 'got', requireFlags: ['heard'] }],
    } as never);
    setGameQuests([
      { id: 'q-talk', npcId: 'n', title: 't', intro: ['たのむ'], done: ['ありがとう'], objective: { kind: 'talk', npcId: 'n', line: 'やあ' }, reward: { power: 50 } },
      { id: 'q-fight', npcId: 'n', title: 't', intro: ['たのむ'], done: ['ありがとう'], objective: { kind: 'talk', npcId: 'n', line: 'やあ' }, reward: { power: 50 }, requireFlags: ['heard'], startBattle: 'b-flag' },
    ] as never);
  });
  afterEach(() => { globalThis.fetch = orig; setNpcs(null); setStory(null); setGameQuests(null); setMonsterOverrides(TEST_MONSTERS); });

  /** 条件が前の状態で見られていれば、どれかが通ってしまう。 */
  const attempts = () => [
    () => handleSearch(env, DID, old, NOW + 60, NS, undefined, 'k1'),
    () => handleStoryBattle(env, DID, 'n', old, NOW + 60, NS),
    () => handleQuestAcceptWithBattle(env, DID, 'q-fight', old, NOW + 60, NS),
    () => handleQuestComplete(env, DID, 'q-talk', NOW + 60, undefined, old),
  ];

  it('移る前は、同じ署名で同じ操作が通る (下のテストが空振りでないこと)', async () => {
    await expect(handleStoryBattle(env, DID, 'n', old, NOW, NS)).resolves.toMatchObject({ monsterId: 'sky-slime' });
    await expect(handleSearch(env, DID, old, NOW, NS, undefined, 'k0')).resolves.toMatchObject({ placed: { itemId: 'herb' } });
    await expect(handleQuestComplete(env, DID, 'q-talk', NOW, undefined, old)).resolves.toMatchObject({ questsDone: ['q-talk'] });
  });

  it('フラグ・依頼・どうぐの条件は移った後の状態で見るので通らず、控えも変わらない', async () => {
    await applyBookmark(env, DID, bm, 'warrior', NOW + 1, async () => GS());
    const kept = structuredClone(pds.store.get(BACKUP));
    const state = pds.gs();
    for (const go of attempts()) await expect(go()).rejects.toMatchObject({ status: 400 });
    expect(pds.gs()).toEqual(state);
    expect(pds.store.get(BACKUP)).toEqual(kept);
  });

  it('節目の場所の署名を戻した後に使っても、節目で満たした条件では通らない', async () => {
    pds = serverPds(seedGs(GS({ power: 0 }))); // パワーがあると、前の場所で有料の「しらべる」はできる (受け入れた)
    globalThis.fetch = pds.fn;
    await applyBookmark(env, DID, { ...bm, flags: ['heard'], keyItems: { 'sky-dew': 1 } }, 'warrior', NOW + 1, async () => GS());
    await restoreBookmark(env, DID, NOW + 2);
    const state = pds.gs();
    for (const go of attempts()) await expect(go()).rejects.toMatchObject({ status: 400 });
    expect(pds.gs()).toEqual(state);
  });
});
