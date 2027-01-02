/**
 * 手編集ワールドの読み込み (web 側) — レコードの**有無**で適用を決める (#660)。
 * edge (`apps/edge/test/world-authoring.test.ts`) と同じ不変条件:
 *   - レコードが存在すれば**空配列でも適用する** (全削除の保存は {npcs: []})
 *   - レコードが無ければ触らない
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { jsonToLex, type Agent } from '@atproto/api';
import { activeMonsters, clearMonsters, clearMonsterArts, monsterArtSvg, encodeMonstersForRecord, setMonsterOverrides, type GameQuestDef, type MonsterDef, allNpcs, setNpcs, innAt, interiorById, setInteriors, setGameQuests, gameQuests, gameQuestsByNpc, setScenario, scenarioEvents, setShopOverrides, shopOverrides, type NpcDef, type ShopOverride, setDialogue, setCharacters, type DialogueData } from '@aozoraquest/core';
import { starterTownNpcs, starterTownQuests, starterTownScenario } from '@aozoraquest/core/src/__tests__/helpers/starter-town-fixture';
import dialogueFixture from '@aozoraquest/core/src/__tests__/fixtures/dialogue.json';
import { loadAuthoredWorld, loadInteriorsRecord, saveInteriors, loadQuestAuthoringRecords, loadScenarioRecord, saveGameQuests, saveScenario } from './world-authoring';
import { TEST_MONSTERS } from '@aozoraquest/core/src/__tests__/helpers/monster-fixture';
import { serveAdminPds } from './__tests__/admin-pds-stub';

const DID = 'did:plc:admin';
const NPC: NpcDef = { id: 'elder', name: '長老', x: 3, y: 4, lines: ['やあ'] };
const SHOP: ShopOverride = { x: 10, y: 20, consumables: [] };

/** 管理者の repo を管理者の PDS として返す (D-PDS-READ-001)。`records` に無いコレクションは RecordNotFound。 */
const adminRepo = (records: Record<string, unknown>, opts?: Parameters<typeof serveAdminPds>[2]) => { serveAdminPds(DID, records, opts); };
/** 管理者の PDS が全レコードで error を返す (通信・認証の失敗)。 */
const adminRepoFailing = (error: Error) => adminRepo({}, { failRecord: () => error });

describe('loadAuthoredWorld: 空配列のレコードを適用する (#660)', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_ADMIN_DIDS', DID);
    setNpcs([NPC]);
    setShopOverrides([SHOP]);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    setNpcs(null);
    setShopOverrides(null);
  });

  it('NPC: {npcs: []} で全 NPC が消える', async () => {
    adminRepo({ npcs: { npcs: [] } });
    await loadAuthoredWorld();
    expect(allNpcs()).toEqual([]);
  });

  it('NPC: レコードが無ければメモリの NPC を保持する', async () => {
    adminRepo({});
    await loadAuthoredWorld();
    expect(allNpcs().map((n) => n.id)).toEqual(['elder']);
  });

  it('NPC: 実 Agent が BlobRef に復元した会話イラストも適用する (#703)', async () => {
    // Agent の getRecord は jsonToLex を通すので blob は BlobRef になる (素の JSON ではない)。
    const portraitImage = { blob: { $type: 'blob' as const, ref: { $link: 'bafkreiggoeve4m273n6umssqskhmof5k3ttaob3qlo46b7h2qk7h4x5dka' }, mimeType: 'image/webp' as const, size: 82630 }, width: 512, height: 768 };
    const npcs = starterTownNpcs().map((n) => n.id === 'futaba-bluesky' ? { ...n, portraitImage } : n);
    const record = jsonToLex({ npcs }) as { npcs: Array<{ portraitImage?: { blob: object } }> };
    expect(record.npcs.find((n) => n.portraitImage)?.portraitImage?.blob.constructor.name).toBe('BlobRef');
    adminRepo({ npcs: record });
    await loadAuthoredWorld();
    expect(allNpcs().find((n) => n.id === 'futaba-bluesky')?.portraitImage).toEqual(portraitImage);
  });

  it('店: {shops: []} で全上書きが外れる', async () => {
    adminRepo({ shops: { shops: [] } });
    await loadAuthoredWorld();
    expect(shopOverrides()).toEqual([]);
  });

  it('店: レコードが無ければメモリの上書きを保持する', async () => {
    adminRepo({});
    await loadAuthoredWorld();
    expect(shopOverrides().map((s) => [s.x, s.y])).toEqual([[10, 20]]);
  });
});

describe('導入データ: draftと保存済み定義の境界', () => {
  afterEach(() => { setScenario(null); setGameQuests(null); setNpcs(null); setInteriors(null, []); });
  it('保存失敗はクエスト/シナリオのglobal定義を変えない。成功後だけ反映', async () => {
    setNpcs(starterTownNpcs());
    const quests = starterTownQuests();
    const putRecord = vi.fn().mockRejectedValue(new Error('offline'));
    const agent = { assertDid: DID, com: { atproto: { repo: { putRecord } } } } as unknown as Agent;
    await expect(saveGameQuests(agent, quests)).rejects.toThrow('offline');
    expect(gameQuests()).toEqual([]);
    putRecord.mockResolvedValue({});
    await saveGameQuests(agent, quests);
    expect(gameQuests()).toEqual(quests);
    putRecord.mockRejectedValue(new Error('offline'));
    await expect(saveScenario(agent, starterTownScenario())).rejects.toThrow('offline');
    expect(scenarioEvents()).toEqual([]);
    putRecord.mockResolvedValue({});
    await saveScenario(agent, starterTownScenario());
    expect(scenarioEvents()).toEqual(starterTownScenario());
  });
  it('saves and reloads multiple identical-title quests for the same NPC through the real validator', async () => {
    setNpcs(starterTownNpcs());
    const q = starterTownQuests().find(q => q.id === 'futaba-tool-care')!;
    const quests = [q, { ...q, id: 'fixture-b' }];
    const putRecord = vi.fn().mockResolvedValue({});
    const agent = { assertDid: DID, com: { atproto: { repo: { putRecord } } } } as unknown as Agent;
    await saveGameQuests(agent, quests);
    expect(putRecord.mock.calls[0]![0].record.quests).toEqual(quests);
    adminRepo({ npcs: { npcs: starterTownNpcs() }, quests: { quests } });
    expect(await loadQuestAuthoringRecords(DID)).toEqual(quests);
    expect(gameQuestsByNpc(q.npcId).map(q => q.id)).toEqual([q.id, 'fixture-b']);
  });
  it('未作成は空。通信/認証失敗はnot foundを含むメッセージでも伝播する', async () => {
    adminRepo({});
    expect(await loadQuestAuthoringRecords(DID)).toEqual([]);
    adminRepoFailing(new Error('network unavailable'));
    await expect(loadQuestAuthoringRecords(DID)).rejects.toThrow('network unavailable');
    await expect(loadScenarioRecord(DID)).rejects.toThrow('network unavailable');
    // 「not found」を含む認証の失敗も、レコードが無いのと取り違えない
    adminRepo({}, { failRecord: () => Response.json({ error: 'AuthenticationRequired', message: 'session not found' }, { status: 401 }) });
    await expect(loadQuestAuthoringRecords(DID)).rejects.toThrow('session not found');
    await expect(loadScenarioRecord(DID)).rejects.toThrow('session not found');
  });
});

describe('内部マップの温泉 (D-ONSEN-001)', () => {
  afterEach(() => { setInteriors(null, null); });
  it('kind が保存・編集画面の読み込み・ゲームの読み込みで残る', async () => {
    const inn = { x: 1, y: 1, price: 0, kind: 'onsen' as const };
    const putRecord = vi.fn().mockResolvedValue({});
    const agent = { assertDid: DID, com: { atproto: { repo: { putRecord } } } } as unknown as Agent;
    const parts = [{ terrain: 'onsen-water', name: '湯', walkable: true }];
    await saveInteriors(agent, [{ id: 'spa', name: '湯', size: 4, parts, tiles: new Uint8Array(16), inn }], []);
    adminRepo({ interiors: putRecord.mock.calls[0]![0].record });
    expect((await loadInteriorsRecord(DID)).maps[0]!.inn).toEqual(inn);
    setInteriors(null, null);
    vi.stubEnv('VITE_ADMIN_DIDS', DID);
    await loadAuthoredWorld();
    expect(innAt('spa', 1, 1)).toEqual(inn);
  });
});

describe('内部マップの外側の絵 (D-CASTLE-002)', () => {
  afterEach(() => { setInteriors(null, null); });
  it('保存・編集画面の読み込み・ゲームの読み込みで残る', async () => {
    const putRecord = vi.fn().mockResolvedValue({});
    const agent = { assertDid: DID, com: { atproto: { repo: { putRecord } } } } as unknown as Agent;
    const parts = [{ terrain: 'castle-floor', name: '床', walkable: true }, { terrain: 'castle-wall', name: '壁', walkable: false }];
    await saveInteriors(agent, [{ id: 'castle', name: '城', size: 4, parts, tiles: new Uint8Array(16), outside: 1 }], []);
    adminRepo({ interiors: putRecord.mock.calls[0]![0].record });
    expect((await loadInteriorsRecord(DID)).maps[0]!.outside).toBe(1);
    setInteriors(null, null);
    vi.stubEnv('VITE_ADMIN_DIDS', DID);
    await loadAuthoredWorld();
    expect(interiorById('castle')?.outside).toBe(1);
  });
});

describe('NPC editor strict load and save', () => {
  afterEach(() => { vi.unstubAllGlobals(); setNpcs(null); setInteriors(null, []); setGameQuests(null); });
  it('never publishes failed NPC saves; presets write only NPC records', async () => {
    const { saveNpcs } = await import('./world-authoring');
    setNpcs([NPC]);
    const next = [{ ...NPC, spritePreset: 'boy' as const }];
    const putRecord = vi.fn().mockRejectedValue(new Error('offline'));
    const agent = { assertDid: DID, com: { atproto: { repo: { putRecord } } } } as unknown as Agent;
    await expect(saveNpcs(agent, next)).rejects.toThrow('offline');
    expect(allNpcs()).toEqual([NPC]);
    putRecord.mockResolvedValue({});
    await saveNpcs(agent, next);
    expect(allNpcs()).toEqual(next);
    expect(putRecord.mock.calls.every(([p]) => p.collection.endsWith('.world.npcs'))).toBe(true);
  });
  it('only true absence allows bundled/empty data, and stale loads cannot publish', async () => {
    const { loadNpcAuthoringRecords } = await import('./world-authoring');
    adminRepo({});
    const empty = await loadNpcAuthoringRecords(DID);
    expect(empty.list).toEqual([]); expect(empty.world.bundled).toBe(true);
    expect(empty.world.tiles.length).toBe(1024 ** 2);
    for (const record of [{ map: { size: 1024, gz: 'not gzip' } }, { npcs: {} }, { tileArt: { arts: { 'npc:x': { size: 16, palette: [''], pixels: 'aA==' } } } }]) {
      adminRepo(record);
      await expect(loadNpcAuthoringRecords(DID)).rejects.toThrow();
    }
    adminRepo({}, { failRecord: () => Response.json({ error: 'AuthenticationRequired', message: 'not found session' }, { status: 401 }) });
    await expect(loadNpcAuthoringRecords(DID)).rejects.toThrow('not found session');
    setNpcs([NPC]);
    adminRepo({});
    await expect(loadNpcAuthoringRecords(DID, () => false)).rejects.toThrow('取り消し');
    expect(allNpcs()).toEqual([NPC]);
  });
});

describe('会話 (D-DIALOGUE-006): 参照チェックと厳密な読み込み', () => {
  afterEach(() => { vi.unstubAllGlobals(); setDialogue(null); setNpcs(null); });
  const bluesky = () => starterTownNpcs().find((n) => n.id === 'futaba-bluesky')!;
  it('会話が話者にしている NPC は NPC の保存で消させない', async () => {
    const { saveNpcs } = await import('./world-authoring');
    setNpcs([bluesky()]); setDialogue(dialogueFixture as DialogueData);
    const putRecord = vi.fn().mockResolvedValue({});
    const agent = { assertDid: DID, com: { atproto: { repo: { putRecord } } } } as unknown as Agent;
    await expect(saveNpcs(agent, [NPC])).rejects.toThrow('futaba-bluesky');
    expect(putRecord).not.toHaveBeenCalled();
  });
  it('存在しない NPC を話者にした会話は保存しない。読めなければ throw (空として扱わない)', async () => {
    const { saveDialogue, loadDialogueAuthoringRecords } = await import('./world-authoring');
    const putRecord = vi.fn().mockResolvedValue({});
    const agent = { assertDid: DID, com: { atproto: { repo: { putRecord } } } } as unknown as Agent;
    await expect(saveDialogue(agent, dialogueFixture as DialogueData, new Set(['elder']))).rejects.toThrow('futaba-bluesky');
    expect(putRecord).not.toHaveBeenCalled();
    await saveDialogue(agent, dialogueFixture as DialogueData, new Set(['futaba-bluesky']));
    expect(putRecord.mock.calls[0]![0]).toMatchObject({ collection: expect.stringMatching(/\.world\.dialogue$/), record: { scenes: dialogueFixture.scenes } });
    adminRepo({});
    expect(await loadDialogueAuthoringRecords(DID)).toEqual({ npcs: [], dialogue: null });
    adminRepoFailing(new Error('network unavailable'));
    await expect(loadDialogueAuthoringRecords(DID)).rejects.toThrow('network unavailable');
  });
});

describe('人物の名前 (D-CHAR-001): 保存のときに id を確かめる', () => {
  afterEach(() => { vi.unstubAllGlobals(); setCharacters(null); setNpcs(null); });
  it('characters に無い人物を指す NPC は保存しない。人物がいれば保存する', async () => {
    const { saveNpcs } = await import('./world-authoring');
    const putRecord = vi.fn().mockResolvedValue({});
    const agent = { assertDid: DID, com: { atproto: { repo: { putRecord } } } } as unknown as Agent;
    const npc = { ...NPC, name: '{c:bluesky}ちゃん' };
    await expect(saveNpcs(agent, [npc])).rejects.toThrow('bluesky');
    expect(putRecord).not.toHaveBeenCalled();
    setCharacters([{ id: 'bluesky', name: 'Bluesky' }]);
    await saveNpcs(agent, [npc]);
    expect(putRecord).toHaveBeenCalledTimes(1);
  });
  it('人物の保存: 使われている人物は消させない。改名は world.characters に書く。読めなければ throw', async () => {
    const { saveCharacters, loadCharactersRecord } = await import('./world-authoring');
    const putRecord = vi.fn().mockResolvedValue({});
    const agent = { assertDid: DID, com: { atproto: { repo: { putRecord } } } } as unknown as Agent;
    setNpcs([{ ...NPC, name: '{c:bluesky}ちゃん' }]);
    await expect(saveCharacters(agent, [])).rejects.toThrow('bluesky');
    expect(putRecord).not.toHaveBeenCalled();
    await saveCharacters(agent, [{ id: 'bluesky', name: 'ブルースカイ' }]);
    expect(putRecord.mock.calls[0]![0]).toMatchObject({ collection: expect.stringMatching(/\.world\.characters$/), record: { characters: [{ id: 'bluesky', name: 'ブルースカイ' }] } });
    adminRepo({ characters: { characters: [{ id: 'x', name: 'X' }] } });
    expect(await loadCharactersRecord(DID)).toEqual([{ id: 'x', name: 'X' }]);
    adminRepo({});
    expect(await loadCharactersRecord(DID)).toEqual([]);
    adminRepoFailing(new Error('offline'));
    await expect(loadCharactersRecord(DID)).rejects.toThrow('offline');
  });
  it('NPC・会話の画面を直接開いても、保存済みの人物を読む (保存のときの確認と「表示: …」に要る)', async () => {
    const { loadNpcAuthoringRecords, loadDialogueAuthoringRecords } = await import('./world-authoring');
    const { currentCharacters } = await import('@aozoraquest/core');
    const records = { characters: { characters: [{ id: 'bluesky', name: 'Bluesky' }] } };
    adminRepo(records);
    await loadDialogueAuthoringRecords(DID);
    expect(currentCharacters()).toEqual([{ id: 'bluesky', name: 'Bluesky' }]);
    setCharacters(null);
    await loadNpcAuthoringRecords(DID);
    expect(currentCharacters()).toEqual([{ id: 'bluesky', name: 'Bluesky' }]);
  });
});

describe('loadAuthoredWorld: monsters は PDS が読めないとき edge の last-good へ倒れる (D-MONSTER-001)', () => {
  const CACHED: MonsterDef[] = [...TEST_MONSTERS, { ...TEST_MONSTERS[0]!, id: 'golden-lantern', name: 'こがねランタン', storyOnly: true }];
  const quest: GameQuestDef = { id: 'q-lantern', title: 'ランタン退治', npcId: 'elder', intro: ['たのむ'], done: ['ありがとう'], objective: { kind: 'defeat', monsterId: 'golden-lantern', count: 1 } };
  /** edge の last-good (admin-cache) への要求。管理者の PDS は serveAdminPds が返し、それ以外がここへ来る。 */
  const edgeFetch = vi.fn<(url: string) => Promise<Response>>();
  const edgeCalls = (name: string) => edgeFetch.mock.calls.filter(([url]) => String(url).endsWith(`/api/world/admin-cache?name=${name}`)).length;
  const kvMonsters = async (url: string) => (url.includes('/api/world/admin-cache?name=monsters')
    ? new Response(JSON.stringify({ cid: 'cid-kv', value: { monsters: encodeMonstersForRecord(CACHED), updatedAt: 'x' } }), { status: 200 })
    : new Response('{}', { status: 404 }));
  const serve = (records: Record<string, unknown>, failRecord?: (collection: string) => Error | undefined) =>
    adminRepo(records, { other: edgeFetch, ...(failRecord ? { failRecord } : {}) });

  beforeEach(() => {
    vi.stubEnv('VITE_ADMIN_DIDS', DID);
    clearMonsters();
    setNpcs([NPC]);
    edgeFetch.mockReset().mockImplementation(kvMonsters);
  });
  afterEach(() => {
    vi.unstubAllEnvs(); vi.unstubAllGlobals();
    setMonsterOverrides(TEST_MONSTERS); setNpcs(null); setGameQuests(null);
  });

  it('PDS の monsters が reject でも edge から 21 体が入り、続く quests の実在検査が通る', async () => {
    serve({ npcs: { npcs: [NPC] }, quests: { quests: [quest] } }, (c) => (c.endsWith('.world.monsters') ? new Error('XRPC upstream failure') : undefined));
    await loadAuthoredWorld();
    expect(activeMonsters().map((m) => m.id)).toEqual(CACHED.map((m) => m.id));
    expect(gameQuests().map((q) => q.id)).toEqual(['q-lantern']);
    expect(edgeCalls('monsters')).toBe(1);
  });

  it('PDS の monsters が読めれば edge を呼ばない', async () => {
    serve({ monsters: { monsters: encodeMonstersForRecord([...TEST_MONSTERS]), updatedAt: 'x' } });
    await loadAuthoredWorld();
    expect(activeMonsters()).toHaveLength(TEST_MONSTERS.length);
    expect(edgeCalls('monsters')).toBe(0);
  });

  it('PDS に monsterArt が無ければ edge の last-good の絵が入る (PR2)', async () => {
    const art = { arts: [{ id: 'slime', svg: '<g fill="{{tint|#57b7ee}}"/>' }], updatedAt: 'x' };
    edgeFetch.mockImplementation(async (url: string) => (url.includes('/api/world/admin-cache?name=monsterArt')
      ? new Response(JSON.stringify({ cid: 'cid-art', value: art }), { status: 200 })
      : new Response('{}', { status: 404 })));
    serve({ monsters: { monsters: encodeMonstersForRecord([...TEST_MONSTERS]), updatedAt: 'x' } });
    await loadAuthoredWorld();
    expect(monsterArtSvg('slime', undefined)).toContain('#57b7ee');
    expect(edgeCalls('monsterArt')).toBe(1);
    clearMonsterArts();
  });

  it('NPC エディタの厳密な読み込みは monsters レコードが無ければ今の値を残す (0 体にしない)', async () => {
    const { loadNpcAuthoringRecords } = await import('./world-authoring');
    setMonsterOverrides(CACHED);
    setGameQuests([quest]);
    serve({ npcs: { npcs: [NPC] }, quests: { quests: [quest] } });
    await loadNpcAuthoringRecords(DID);
    expect(activeMonsters()).toHaveLength(CACHED.length);
    expect(gameQuests().map((q) => q.id)).toEqual(['q-lantern']);
    expect(edgeFetch).not.toHaveBeenCalled(); // 厳密な読み込みは edge を読まない
  });
});
