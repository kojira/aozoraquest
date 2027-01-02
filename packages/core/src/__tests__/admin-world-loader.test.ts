/**
 * 管理ワールドの共通ローダー (Refs #718)。web と edge の両方がこれを通る。
 * 順序と適用規則 (#660: 無ければ触らない / 空配列も適用 / monsters・items は空なら触らない)。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ADMIN_WORLD_RECORDS, activeMonsters, allNpcs, clearMonsters, encodeMonstersForRecord, gameQuests, loadAdminWorld,
  scenarioEvents, setGameQuests, setMonsterOverrides, setNpcs, setScenario, setShopOverrides, shopOverrides,
  BASE_PARTS, encodeWorldMap, interiorById, interiorTerrainAt, setInteriors, setWorldMap, worldParts, WORLD_SIZE, type WorldPart,
  clearMonsterArts, monsterArtSvg, DIALOGUE_SCENE_IDS, sceneLines, setDialogue, type AdminWorldRecordCache, type AdminWorldRecordName, type MonsterDef, type NpcDef,
} from '../index.js';
import { TEST_MONSTERS } from './helpers/monster-fixture.js';

const NPC: NpcDef = { id: 'elder', name: '長老', x: 3, y: 4, lines: ['やあ'] };

async function load(records: Partial<Record<AdminWorldRecordName, unknown>>, fail: AdminWorldRecordName[] = []) {
  const read: AdminWorldRecordName[] = [];
  const errors: AdminWorldRecordName[] = [];
  await loadAdminWorld(async (name) => {
    read.push(name);
    if (fail.includes(name)) throw new Error(`boom ${name}`);
    return records[name] ?? null;
  }, (name) => errors.push(name));
  return { read, errors };
}

describe('loadAdminWorld', () => {
  afterEach(() => { setNpcs(null); setShopOverrides(null); setGameQuests(null); setScenario(null); });

  it('読み込み順は唯一の定義 (characters は先頭 D-CHAR-001、shops と casino は items の後、quests は npcs/monsters/items の後、scenario は quests の後、story は scenario の後、dialogue は最後)', async () => {
    const { read } = await load({});
    expect(read).toEqual([...ADMIN_WORLD_RECORDS]);
    expect(read).toEqual(['characters', 'map', 'tileArt', 'monsters', 'monsterArt', 'items', 'casino', 'shops', 'npcs', 'jobs', 'interiors', 'quests', 'scenario', 'story', 'dialogue']);
  });

  it('空配列のレコードは適用する (#660)', async () => {
    setNpcs([NPC]);
    setShopOverrides([{ x: 10, y: 20, consumables: [] }]);
    await load({ npcs: { npcs: [] }, shops: { shops: [] }, quests: { quests: [] }, scenario: { events: [] } });
    expect(allNpcs()).toEqual([]);
    expect(shopOverrides()).toEqual([]);
    expect(gameQuests()).toEqual([]);
    expect(scenarioEvents()).toEqual([]);
  });

  it('レコードが無ければメモリの定義を保持する', async () => {
    setNpcs([NPC]);
    await load({});
    expect(allNpcs().map((n) => n.id)).toEqual(['elder']);
  });

  it('1 レコードの失敗は後続を止めない (地図の失敗でも NPC は読む)', async () => {
    setNpcs([NPC]);
    const { errors } = await load({ npcs: { npcs: [] } }, ['map', 'shops']);
    expect(errors).toEqual(['map', 'shops']);
    expect(allNpcs()).toEqual([]);
  });

  it('dialogue はあれば適用し、無ければ触らない。壊れていればエラーにして今の値を保つ (D-DIALOGUE-006)', async () => {
    const scenes = (text: string) => ({ scenes: DIALOGUE_SCENE_IDS.map((id) => ({ id, lines: [{ text }] })) });
    try {
      await load({ dialogue: scenes('読んだ文') });
      expect(sceneLines('inn.thanks')).toEqual([{ text: '読んだ文' }]);
      await load({});
      expect(sceneLines('inn.thanks')).toEqual([{ text: '読んだ文' }]);
      const { errors } = await load({ dialogue: { scenes: [] } });
      expect(errors).toEqual(['dialogue']);
      expect(sceneLines('inn.thanks')).toEqual([{ text: '読んだ文' }]);
    } finally { setDialogue(null); }
  });
});

describe('loadAdminWorld: 外側の絵を持つ内部マップは共通パーツに左右されない (D-CASTLE-002)', () => {
  afterEach(() => { setInteriors(null, null); setWorldMap(null); });
  const b64 = async (tiles: Uint8Array) => Buffer.from(await encodeWorldMap(tiles)).toString('base64');
  const WALL: WorldPart = { terrain: 'castle-wall', name: '壁', walkable: false };
  // 城の「外側の絵」と同じ 8 番が、共通パーツでは 壁 / 歩ける / 無い / 読めない
  const cases: Array<[string, WorldPart[] | 'fail']> = [
    ['共通パーツも壁', [...BASE_PARTS, WALL]],
    ['共通パーツが歩けるようになった', [...BASE_PARTS, { ...WALL, walkable: true }]],
    ['共通パーツが消えた', BASE_PARTS.slice(0, 2)],
    ['地図が読めない', 'fail'],
  ];
  for (const [label, shared] of cases) {
    it(`${label}: 内部マップは全部残り、外側の絵も変わらない`, async () => {
      const gz = await b64(new Uint8Array(16));
      const parts = [...BASE_PARTS, WALL];
      const interiors = { interiors: [{ id: 'castle', name: '城', size: 4, gz, parts, outside: 8 }, { id: 'room', name: 'へや', size: 4, gz }], gates: [] };
      const map = shared === 'fail' ? null : { size: WORLD_SIZE, gz: await b64(new Uint8Array(WORLD_SIZE * WORLD_SIZE)), parts: shared };
      const { errors } = await load({ map, interiors }, shared === 'fail' ? ['map'] : []);
      expect(errors).toEqual(shared === 'fail' ? ['map'] : []);
      if (shared !== 'fail') expect(worldParts()).toEqual(shared);
      expect(interiorTerrainAt(interiorById('castle')!, -1, 0)).toBe('castle-wall');
      expect(interiorById('room')).toBeDefined();
    });
  }
});

/** KV の last-good (dev の実データと同じ 21 体: 20 体 + ストーリー専用 1 体)。 */
const CACHED: MonsterDef[] = [...TEST_MONSTERS, { ...TEST_MONSTERS[0]!, id: 'golden-lantern', name: 'こがねランタン', storyOnly: true }];
const record = (list: readonly MonsterDef[]) => ({ monsters: encodeMonstersForRecord([...list]), updatedAt: '2026-10-09T00:00:00Z' });

function fakeCache(value: unknown): AdminWorldRecordCache & { write: ReturnType<typeof vi.fn> } {
  return { names: ['monsters'], read: vi.fn(async () => value), write: vi.fn(async () => {}) };
}

async function loadMonsters(pds: () => unknown, cache: AdminWorldRecordCache) {
  const errors: AdminWorldRecordName[] = [];
  await loadAdminWorld(async (name) => (name === 'monsters' ? pds() : null), (name) => errors.push(name), cache);
  return errors;
}

describe('loadAdminWorld: monsters の cache 経路 (D-MONSTER-001)', () => {
  afterEach(() => setMonsterOverrides(TEST_MONSTERS));

  const failing: Array<[string, () => unknown]> = [
    ['PDS が throw', () => { throw new Error('pds down'); }],
    ['RecordNotFound (null)', () => null],
    ['monsters 配列が空', () => ({ monsters: [], updatedAt: 'x' })],
    ['検証 NG (tier1 が 1 体)', () => record([TEST_MONSTERS[0]!])],
  ];
  for (const [label, pds] of failing) {
    it(`${label} のときは KV の 21 体が入り、write しない`, async () => {
      clearMonsters();
      const cache = fakeCache(record(CACHED));
      const errors = await loadMonsters(pds, cache);
      expect(activeMonsters().map((m) => m.id)).toEqual(CACHED.map((m) => m.id));
      expect(cache.write).not.toHaveBeenCalled();
      expect(errors).toEqual(label.startsWith('RecordNotFound') ? [] : ['monsters']);
    });
  }

  it('PDS が OK なら PDS の値を適用し、その値で write を 1 回呼ぶ', async () => {
    clearMonsters();
    const value = record(TEST_MONSTERS);
    const cache = fakeCache(record(CACHED));
    await loadMonsters(() => value, cache);
    expect(activeMonsters()).toHaveLength(TEST_MONSTERS.length);
    expect(cache.write).toHaveBeenCalledTimes(1);
    expect(cache.write).toHaveBeenCalledWith('monsters', value);
    expect(cache.read).not.toHaveBeenCalled();
  });

  it('PDS も KV も無ければ 0 体のまま (新規環境は戦闘なし)', async () => {
    clearMonsters();
    await loadMonsters(() => null, fakeCache(null));
    expect(activeMonsters()).toHaveLength(0);
  });

  it('cache が無くても、空のレコードは今の値を触らずエラーとして報告する', async () => {
    const errors: AdminWorldRecordName[] = [];
    await loadAdminWorld(async (name) => (name === 'monsters' ? { monsters: [] } : null), (name) => errors.push(name));
    expect(activeMonsters()).toHaveLength(TEST_MONSTERS.length);
    expect(errors).toEqual(['monsters']);
  });
});

describe('loadAdminWorld: monsterArt (D-MONSTER-001 PR2)', () => {
  afterEach(() => clearMonsterArts());
  const ART = { arts: [{ id: 'slime', svg: '<g fill="{{tint|#57b7ee}}"/>' }], updatedAt: 'x' };
  const artCache = (value: unknown) => ({ names: ['monsters', 'monsterArt'] as AdminWorldRecordName[], read: vi.fn(async () => value), write: vi.fn(async () => {}) });

  it('PDS の絵を適用し、cache に write する', async () => {
    const cache = artCache(null);
    await loadAdminWorld(async (name) => (name === 'monsterArt' ? ART : name === 'monsters' ? record(TEST_MONSTERS) : null), () => {}, cache);
    expect(monsterArtSvg('slime', undefined)).toContain('fill="#57b7ee"');
    expect(cache.write).toHaveBeenCalledWith('monsterArt', ART);
  });

  it('PDS が throw / 検証 NG のときは KV の絵が入り、壊れた値は write しない', async () => {
    for (const pds of [() => { throw new Error('down'); }, () => ({ arts: [{ id: 'slime', svg: '<script>' }] })]) {
      clearMonsterArts();
      const cache = artCache(ART);
      await loadAdminWorld(async (name) => (name === 'monsterArt' ? pds() : name === 'monsters' ? record(TEST_MONSTERS) : null), () => {}, cache);
      expect(monsterArtSvg('slime', '#e0574a')).toContain('fill="#e0574a"');
      expect(cache.write).not.toHaveBeenCalledWith('monsterArt', expect.anything());
    }
  });
});

describe('loadAdminWorld: 読みは同時に始め、適用は決まった順 (D-MOVE-PERF-001)', () => {
  afterEach(() => { setNpcs(null); });

  it('すべてのレコードの読みが、どれかが返る前に始まる。適用の順は変わらない', async () => {
    const started: AdminWorldRecordName[] = [];
    const applied: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const done = loadAdminWorld(async (name) => {
      started.push(name);
      await gate;
      if (name === 'npcs') { applied.push('npcs'); return { npcs: [NPC] }; }
      return null;
    }, () => {});
    await new Promise((r) => setTimeout(r, 0));
    expect(started).toEqual([...ADMIN_WORLD_RECORDS]);
    release();
    await done;
    expect(allNpcs().map((n) => n.id)).toEqual(['elder']);
  });
});
