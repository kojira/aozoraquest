import { captureNpcPlacementWorld } from './npc-placement';
import type { Agent } from '@atproto/api';
import {
  setCasinoTables,
  type CasinoTables,
  decodeWorldMap,
  loadAdminWorld,
  BASE_PARTS,
  decodeTileArt,
  bundledWorldMapTiles,
  tileArtTerrains,
  setTileArt,
  dumpTileArts,
  encodeWorldMap,
  loadStaticWorldMap,
  loadTileArts,
  setGameQuests,
  validateGameQuests,
  preciousIssue,
  validateScenario,
  assertStoryFlagTotal,
  currentStory,
  missingStoryBattle,
  currentDialogue,
  missingDialogueNpc,
  setDialogue,
  validateDialogue,
  type DialogueData,
  setInteriors,
  setScenario,
  setJobOverrides,
  setItemOverrides,
  setMonsterOverrides,
  decodeMonstersFromRecord,
  encodeMonstersForRecord,
  decodeItemsFromRecord,
  encodeItemsForRecord,
  setNpcs,
  validateNpcs,
  setShopOverrides,
  setTownOverrides,
  setWorldMap,
  setWorldParts,
  worldParts,
  worldMapTiles,
  worldTownOverrides,
  WORLD_SIZE,
  type EquipmentDef,
  type Gate,
  type GameQuestDef,
  type InteriorMap,
  type ScenarioEvent,
  type JobOverride,
  type ItemDefData,
  type MonsterDef,
  type NpcDef,
  type ShopOverride,
  type TileArtRecord,
  type TownOverride,
  type WorldPart,
  type AdminWorldRecordCache,
  characterTextsInRecord,
  currentCharacters,
  missingCharacterRef,
  setCharacters,
  validateCharacters,
  danglingRefs,
  describeDanglingRef,
  type CharacterDef,
  type AdminWorldRecordName,
  placedItemsSaveIssue,
  setStory,
  validateStory,
  type NpcPlacementWorld,
  type PlacedItemDef,
  type StoryData,
} from '@aozoraquest/core';
import { EDGE_URL } from './edge-config';
import { ADMIN_COL, ADMIN_WORLD_COL } from './collections';
import { getPrimaryAdminDid } from './runtime-config';
import { putRecord } from './atproto';
import { getRecordForDid } from './repo-read';

/**
 * **手編集したワールドを管理者 PDS に保存し、全員が読む** (#421)。
 *
 * 保存先を管理者の repo にするのは、`config.flags` 等と同じ理由 —
 * **全環境・全ユーザーが同じ 1 か所を見る**必要があるため。
 *
 * **移動判定は edge が権威**なので、edge も同じレコードを読まないと
 * 「画面では歩けるのにサーバーが弾く」= その場から動けなくなる。
 * edge 側は `apps/edge/src/world-authoring.ts` が同じ rkey を読む。
 */

/** 1 レコード 1 世界なので rkey は固定。 */
const RKEY = 'self';

/** 保存のときだけ見る: 文の人物の名前 {c:id} が、読み込み済みの characters にいること (edge の PUT と同じ検査。D-CHAR-001)。 */
function assertCharactersExist(name: AdminWorldRecordName, value: unknown): void {
  const missing = missingCharacterRef(characterTextsInRecord(name, value), new Set(currentCharacters().map((c) => c.id)));
  if (missing) throw new Error(missing);
}

export interface WorldMapRecord {
  /** 一辺のタイル数 (現状 1024)。 */
  size: number;
  /** 1 タイル 1 バイトのパレット索引を gzip → base64。 */
  gz: string;
  /** index → 地形 id。省略時は既定パレット (後方互換)。 */
  palette?: string[];
  /** index → パーツ (通行判定の元 + 表示名)。「縦の橋」のような増設ぶんもここに入る。 */
  parts?: WorldPart[];
  /** 街の差分 (名前が無ければその座標の街を消す)。**地形の画像では表せない**ので別枠。 */
  towns?: TownOverride[];
  updatedAt: string;
}

export interface TileArtCollectionRecord {
  /** 地形 id → ドット絵。 */
  arts: Record<string, TileArtRecord>;
  updatedAt: string;
}

const toBase64 = (bytes: Uint8Array): string => {
  let bin = '';
  // 一度に渡すと引数が多すぎて落ちるので分割する (27 KB でも 27,000 引数になる)。
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
};

const fromBase64 = (b64: string): Uint8Array => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

/** 編集中の地図を保存する。**管理者本人の repo にしか書けない** (putRecord は自分の repo)。 */
export async function saveWorldMap(agent: Agent, palette?: string[]): Promise<number> {
  const tiles = worldMapTiles();
  if (!tiles) throw new Error('地図が読み込まれていない');
  const gz = await encodeWorldMap(tiles);
  const towns = [...worldTownOverrides()];
  const rec: WorldMapRecord = {
    size: WORLD_SIZE,
    gz: toBase64(gz),
    ...(palette ? { palette } : {}),
    parts: [...worldParts()],
    ...(towns.length ? { towns } : {}),
    updatedAt: new Date().toISOString(),
  };
  await putRecord(agent, ADMIN_COL.worldMap, RKEY, rec);
  return gz.length;
}

/**
 * 描いたドット絵をまとめて保存する。
 *
 * **パーツ一覧 (地図レコード) も一緒に書く。** 絵タブで保存したのに増やしたパーツが
 * 保存されず、次に読み込んだとき一覧から消える、という事故が起きた。
 * 「絵を保存したのにパーツが消える」は追いようがないので、ここで揃えて書く。
 */
export async function saveTileArts(agent: Agent): Promise<number> {
  const arts = dumpTileArts();
  const rec: TileArtCollectionRecord = { arts, updatedAt: new Date().toISOString() };
  await putRecord(agent, ADMIN_COL.tileArt, RKEY, rec);
  if (worldMapTiles()) await saveWorldMap(agent);
  return Object.keys(arts).length;
}

/** 管理者の世界のレコードが読めなかった (通信・PDS の失敗)。レコードが無いだけ (RecordNotFound) は含めない。 */
export class AuthoredWorldLoadError extends Error {
  constructor(readonly failed: readonly AdminWorldRecordName[], readonly errors: readonly unknown[]) {
    super(`管理者の世界を読めなかった: ${failed.join(', ')}`);
    this.name = 'AuthoredWorldLoadError';
  }
}

/**
 * 保存済みの世界を読み込む。**無ければ同梱の地図に倒す** (生成そのまま)。
 *
 * **管理者の repo は管理者の PDS から無認証で読む** (D-PDS-READ-001)。ログインした人の agent に
 * 聞くと、その人の PDS が他人の repo を返さない (400 RecordNotFound) とき、レコードが無いのと
 * 区別できず、はじめの場面も街の中もモンスターも無い世界になっていた。
 *
 * **読めなかったら黙って続けない。** 通信・PDS の失敗は console.error を出して
 * AuthoredWorldLoadError を投げる (画面は「せかいを読みこめませんでした」と再読み込み)。
 * monsters / monsterArt は edge の last-good に倒れるので数えない (D-MONSTER-001)。
 * レコードの中身が不正なだけのときは、今までどおりそのレコードだけ飛ばす (warn)。
 */
export async function loadAuthoredWorld(): Promise<void> {
  const adminDid = getPrimaryAdminDid();
  if (!adminDid) {
    await loadStaticWorldMap().catch((e) => console.warn('[world] static map load failed', e));
    return;
  }
  const readFailures = new Map<AdminWorldRecordName, unknown>();
  // 順序と適用規則は core の loadAdminWorld が唯一の定義 (edge と同じ。Refs #718)。
  // 地図が読めなければ同梱の地図に倒れる。BlobRef は保存形の JSON へ戻す (#703)。
  await loadAdminWorld(
    async (name) => {
      try {
        return adminRecordJson(await getRecordForDid(adminDid, ADMIN_WORLD_COL[name], RKEY, { strict: true }));
      } catch (e) {
        if (!edgeRecordCache.names.includes(name)) readFailures.set(name, e);
        throw e;
      }
    },
    (name, e) => console.warn(`[world] ${name} load failed`, e),
    edgeRecordCache,
  );
  if (readFailures.size) {
    const failed = [...readFailures.keys()];
    console.error('[world] admin world load failed', failed, [...readFailures.values()]);
    throw new AuthoredWorldLoadError(failed, [...readFailures.values()]);
  }
}

/** **PDS の monsters / monsterArt が読めない / 無いときだけ** edge の last-good (KV) を読む (D-MONSTER-001)。
 *  これが無いと monsters の読み込みが一度失敗しただけで quests / story の実在検査が落ちる。
 *  write は edge だけが行う。厳密な読み込み (loadNpcAuthoringRecords) と保存は PDS だけを読む。 */
const edgeRecordCache: AdminWorldRecordCache = {
  names: ['monsters', 'monsterArt'],
  read: async (name) => {
    const res = await fetch(`${EDGE_URL ?? ''}/api/world/admin-cache?name=${encodeURIComponent(name)}`);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`admin-cache ${name}: HTTP ${res.status}`);
    return ((await res.json()) as { value?: unknown }).value ?? null;
  },
  write: async () => {},
};

// ─── モンスター (#419) ─────────────────────────────────────

/** 保存レコードの形。monsters の小数の欄は文字列 (#740。encodeMonstersForRecord / decodeMonstersFromRecord)。 */
export interface MonstersRecord {
  monsters: unknown[];
  updatedAt: string;
}

/** 編集したモンスターを保存する。 */
export async function saveMonsters(agent: Agent, monsters: MonsterDef[]): Promise<number> {
  // 保存前に core の検証を通す (壊れた 1 体で全体を落とす)。通れば適用もされる。
  assertCharactersExist('monsters', { monsters });
  const precious = preciousIssue({ monsters }); // まれなドロップは貴重な装備 (D-RARE-GEAR-001)
  if (precious) throw new Error(precious);
  setMonsterOverrides(monsters);
  const rec: MonstersRecord = { monsters: encodeMonstersForRecord(monsters), updatedAt: new Date().toISOString() };
  await putRecord(agent, ADMIN_COL.monsters, RKEY, rec);
  return monsters.length;
}

// ─── どうぐ・装備 (#420) ────────────────────────────────────

/** 保存レコードの形。どうぐの効果の小数の欄は文字列 (encodeItemsForRecord / decodeItemsFromRecord)。 */
export interface ItemsRecordData {
  items: unknown[];
  equipment: EquipmentDef[];
  updatedAt: string;
}

/** 編集したどうぐ・装備を保存する (core の検証を通る = 壊れた 1 件で全体を落とす)。 */
export async function saveItems(agent: Agent, items: ItemDefData[], equipment: EquipmentDef[]): Promise<void> {
  assertCharactersExist('items', { items });
  const precious = preciousIssue({ equipment }); // 貴重な装備の値札・段 (D-RARE-GEAR-001)
  if (precious) throw new Error(precious);
  setItemOverrides({ items, equipment });
  const rec: ItemsRecordData = { items: encodeItemsForRecord(items), equipment, updatedAt: new Date().toISOString() };
  await putRecord(agent, ADMIN_COL.items, RKEY, rec);
}

// ─── 店のラインナップ (#422) ────────────────────────────────

/** 店ごとの上書きを保存する (core の検証を通る = 未知 id は保存で弾かれる)。 */
export async function saveShops(agent: Agent, shops: ShopOverride[]): Promise<void> {
  assertCharactersExist('shops', { shops });
  setShopOverrides(shops);
  await putRecord(agent, ADMIN_COL.shops, RKEY, { shops, updatedAt: new Date().toISOString() });
}

// ─── カジノ (D-CASINO-001) ─────────────────────────────────────

/** カジノの表を保存する (形・RTP 85〜98%・景品は casinoOnly を core で検証してから)。 */
export async function saveCasino(agent: Agent, tables: CasinoTables): Promise<void> {
  setCasinoTables(tables);
  await putRecord(agent, ADMIN_WORLD_COL.casino, RKEY, { ...tables, updatedAt: new Date().toISOString() });
}

// ─── NPC (#425) ─────────────────────────────────────────────

/** NPC を保存する (core の検証を通る = 壊れた 1 人で全体が落ちる)。 */
export async function saveNpcs(agent: Agent, npcs: NpcDef[], isCurrent = () => true): Promise<void> {
  validateNpcs(npcs);
  assertCharactersExist('npcs', { npcs });
  // 会話データが話者・上書きに使っている NPC は消させない (edge と同じ検査。D-DIALOGUE-006)。
  const missing = missingStoryBattle(npcs, []) ?? missingDialogueNpc(currentDialogue(), new Set(npcs.map((n) => n.id)));
  if (missing) throw new Error(missing);
  if (!isCurrent()) throw new Error('保存を取り消しました');
  await putRecord(agent, ADMIN_COL.npcs, RKEY, { npcs, updatedAt: new Date().toISOString() });
  if (isCurrent()) setNpcs(npcs);
}

/**
 * ジョブのレコードだけを読む (#544)。**読めたかどうかを返す**のが要点 —
 * loadAuthoredWorld は失敗を握り潰すので、エディタがそれを使うと
 * 「読み込み失敗 → コード値が並ぶ → 保存 → 保存済みの調整が全職ぶん消える」が起きる。
 * `null` = レコードが無い (初回)。throw = 読めなかった (保存させてはいけない)。
 */
export async function loadJobsRecord(adminDid: string): Promise<JobOverride[] | null> {
  const rec = await getAuthoringRecord<{ jobs?: JobOverride[] }>(adminDid, ADMIN_COL.jobs, RKEY);
  if (!rec?.jobs) return null;
  setJobOverrides(rec.jobs);
  return rec.jobs;
}

/**
 * 内部マップとゲート (#424)。タイルは gzip+base64 (フィールドの地図と同じ形式)。
 * setInteriors が先に検証で落とす (行き先が無いゲートを保存させない)。
 */
export async function saveInteriors(agent: Agent, maps: InteriorMap[], gates: Gate[]): Promise<void> {
  assertCharactersExist('interiors', { interiors: maps });
  setInteriors(maps, gates);
  const interiors = [];
  for (const m of maps) {
    const { tiles, ...rest } = m;
    interiors.push({ ...rest, gz: toBase64(await encodeWorldMap(tiles)) });
  }
  await putRecord(agent, ADMIN_COL.interiors, RKEY, { interiors, gates, updatedAt: new Date().toISOString() });
}

/** 内部マップだけを読む (エディタ用。読めたかどうかを返す = 上書き事故を防ぐ)。 */
export async function loadInteriorsRecord(adminDid: string): Promise<{ maps: InteriorMap[]; gates: Gate[] }> {
  const rec = await getAuthoringRecord<{ interiors?: Array<Omit<InteriorMap, 'tiles'> & { gz: string }>; gates?: Gate[] }>(adminDid, ADMIN_COL.interiors, RKEY);
  const maps: InteriorMap[] = [];
  for (const m of rec?.interiors ?? []) {
    const { gz, ...rest } = m;
    maps.push({ ...rest, tiles: await decodeWorldMap(fromBase64(gz)) });
  }
  const gates = rec?.gates ?? [];
  setInteriors(maps, gates);
  return { maps, gates };
}

/** シナリオ (#545)。setScenario が先に検証で落とす (存在しないクエストを条件にさせない)。 */
export async function saveScenario(agent: Agent, events: ScenarioEvent[]): Promise<void> {
  validateScenario(events);
  assertCharactersExist('scenario', { events });
  assertStoryFlagTotal(events, currentStory());
  await putRecord(agent, ADMIN_COL.scenario, RKEY, { events, updatedAt: new Date().toISOString() });
  setScenario(events);
}

/** シナリオだけを読む (エディタ用。読めたかどうかを返す = 上書き事故を防ぐ)。 */
export async function loadScenarioRecord(adminDid: string): Promise<ScenarioEvent[]> {
  const rec = await getAuthoringRecord<{ events?: ScenarioEvent[] }>(adminDid, ADMIN_COL.scenario, RKEY);
  if (rec && !Array.isArray(rec.events)) throw new Error('シナリオ レコードが不正');
  const events = rec?.events ?? [];
  setScenario(events);
  return events;
}

/** ジョブのパラメータ (#544)。setJobOverrides が先に検証で落とす。 */
export async function saveJobs(agent: Agent, jobs: JobOverride[]): Promise<void> {
  setJobOverrides(jobs);
  await putRecord(agent, ADMIN_COL.jobs, RKEY, { jobs, updatedAt: new Date().toISOString() });
}

/** ゲーム内クエスト (#423)。setGameQuests が先に検証で落とす (壊れた定義を保存させない)。 */
export async function saveGameQuests(agent: Agent, quests: GameQuestDef[]): Promise<void> {
  validateGameQuests(quests);
  const precious = preciousIssue({ quests }); // 報酬の装備 (D-RARE-GEAR-001。edge の管理 API と同じ検査)
  if (precious) throw new Error(precious);
  assertCharactersExist('quests', { quests });
  const missing = missingStoryBattle([], quests);
  if (missing) throw new Error(missing);
  await putRecord(agent, ADMIN_COL.quests, RKEY, { quests, updatedAt: new Date().toISOString() });
  setGameQuests(quests);
}

/** 導入データの編集用。読込み失敗を空リストとして保存させない。 */
export async function loadQuestAuthoringRecords(adminDid: string): Promise<GameQuestDef[]> {
  // Referenced records must be persisted, not another editor's unsaved in-memory draft.
  const npcs = await getAuthoringRecord<{ npcs: NpcDef[] }>(adminDid, ADMIN_COL.npcs, RKEY);
  if (npcs && !Array.isArray(npcs.npcs)) throw new Error('NPC レコードが不正');
  setNpcs(npcs?.npcs ?? []);
  const interiors = await getAuthoringRecord<{ interiors: Array<Omit<InteriorMap, 'tiles'> & { gz: string }>; gates: Gate[] }>(adminDid, ADMIN_COL.interiors, RKEY);
  if (interiors && (!Array.isArray(interiors.interiors) || !Array.isArray(interiors.gates))) throw new Error('内部マップ レコードが不正');
  const maps: InteriorMap[] = [];
  for (const m of interiors?.interiors ?? []) {
    const { gz, ...rest } = m;
    maps.push({ ...rest, tiles: await decodeWorldMap(fromBase64(gz)) });
  }
  setInteriors(maps, interiors?.gates ?? []);
  const rec = await getAuthoringRecord<{ quests: GameQuestDef[] }>(adminDid, ADMIN_COL.quests, RKEY);
  if (rec && !Array.isArray(rec.quests)) throw new Error('クエスト レコードが不正');
  const quests = rec?.quests ?? [];
  setGameQuests(quests);
  return quests;
}

/**
 * Agent の getRecord は blob を `BlobRef` (ref は CID オブジェクト) に復元して返す。NPC 画像の
 * 検証 (`assertNpcImage`) と edge は保存形の JSON (`{$type:'blob', ref:{$link}}`) を前提にするので、
 * 読んだ管理レコードは JSON 表現へ戻してから使う (戻さないと NPC レコード全体が不正扱いで落ちる。#703)。
 * `lexToJson` は依存に @atproto/lexicon が 2 版入っていて instanceof が外れ、実応答を戻せなかった。
 * `BlobRef.toJSON()` は版によらず保存形を返すので JSON 往復で戻す。
 */
function adminRecordJson<T>(value: T): T {
  return value == null ? value : JSON.parse(JSON.stringify(value)) as T;
}

/** 通信/認証失敗を「まだレコードが無い」と取り違えない編集用読込み (管理者の PDS から。D-PDS-READ-001)。 */
async function getAuthoringRecord<T>(repo: string, collection: string, rkey: string): Promise<T | null> {
  return adminRecordJson(await getRecordForDid<T>(repo, collection, rkey, { strict: true }));
}

/** Strict NPC editor load. No communication/decode failure may masquerade as an empty map. */
export async function loadNpcAuthoringRecords(adminDid: string, isCurrent = () => true) {
  const read = <T,>(collection: string) => getAuthoringRecord<T>(adminDid, collection, RKEY);
  const [map, art, items, monsters, npcs, interior, quests] = await Promise.all([
    read<WorldMapRecord>(ADMIN_COL.worldMap), read<TileArtCollectionRecord>(ADMIN_COL.tileArt),
    read<ItemsRecordData>(ADMIN_COL.items), read<MonstersRecord>(ADMIN_COL.monsters),
    read<{ npcs: NpcDef[] }>(ADMIN_COL.npcs),
    read<{ interiors: Array<Omit<InteriorMap, 'tiles'> & { gz: string }>; gates: Gate[] }>(ADMIN_COL.interiors),
    read<{ quests: GameQuestDef[] }>(ADMIN_COL.quests),
  ]);
  // NPC の保存で参照チェックに使う (読めなければ保存させない)。
  const dialogue = await read<DialogueData>(ADMIN_WORLD_COL.dialogue);
  const characters = await readCharacters(adminDid);
  if (map && (typeof map.gz !== 'string' || map.size !== WORLD_SIZE)) throw new Error('地図レコードが不正');
  if (art && (!art.arts || typeof art.arts !== 'object' || Array.isArray(art.arts))) throw new Error('絵レコードが不正');
  if (items && (!Array.isArray(items.items) || !Array.isArray(items.equipment))) throw new Error('アイテムレコードが不正');
  if (monsters && !Array.isArray(monsters.monsters)) throw new Error('モンスターレコードが不正');
  if (npcs && !Array.isArray(npcs.npcs)) throw new Error('NPCレコードが不正');
  if (quests && !Array.isArray(quests.quests)) throw new Error('クエストレコードが不正');
  if (interior && (!Array.isArray(interior.interiors) || !Array.isArray(interior.gates))) throw new Error('内部マップレコードが不正');
  const tiles = map ? await decodeWorldMap(fromBase64(map.gz)) : await bundledWorldMapTiles();
  const maps: InteriorMap[] = [];
  for (const m of interior?.interiors ?? []) {
    const { gz, ...rest } = m;
    maps.push({ ...rest, tiles: await decodeWorldMap(fromBase64(gz)) });
  }
  const arts = Object.entries(art?.arts ?? {}).map(([key, value]) => [key, decodeTileArt(value)] as const);
  // There are no awaits after this guard. Superseded sessions cannot publish stale responses.
  if (!isCurrent()) throw new Error('読み込みを取り消しました');
  const parts = map?.parts ?? map?.palette?.map((terrain) => ({ terrain, name: terrain })) ?? BASE_PARTS;
  if (!Array.isArray(parts)) throw new Error('地図パーツが不正');
  setWorldParts(parts);
  setWorldMap({ tiles, size: WORLD_SIZE, parts });
  setTownOverrides(map?.towns ?? null);
  setItemOverrides(items ? { items: decodeItemsFromRecord(items.items), equipment: items.equipment } : null);
  // monsters のレコードが無い (空) ときは触らない: loadAuthoredWorld で入った今の値 (edge cache 由来を含む) を残す。
  // 0 体にすると、quests があるのに setGameQuests の実在検査が落ちて NPC エディタが読み込めなくなる。
  const authoredMonsters = monsters ? decodeMonstersFromRecord(monsters.monsters) : [];
  if (authoredMonsters.length) setMonsterOverrides(authoredMonsters);
  setCharacters(characters);
  setNpcs(npcs?.npcs ?? []);
  setInteriors(maps, interior?.gates ?? []);
  setGameQuests(quests?.quests ?? []);
  setDialogue(dialogue);
  for (const key of tileArtTerrains()) setTileArt(key, null);
  for (const [key, value] of arts) setTileArt(key, value);
  const list = structuredClone(npcs?.npcs ?? []);
  return { list, world: captureNpcPlacementWorld(list, !map) };
}

// ─── 会話 (D-DIALOGUE-006) ─────────────────────────────────

/** 会話エディタの読み込み。保存済みの NPC (話者の一覧と参照チェック) と会話。読めなければ throw (保存させない)。
 *  会話が無ければ null (空の状態から始める)。 */
export async function loadDialogueAuthoringRecords(adminDid: string): Promise<{ npcs: NpcDef[]; dialogue: DialogueData | null }> {
  const npcs = await getAuthoringRecord<{ npcs: NpcDef[] }>(adminDid, ADMIN_COL.npcs, RKEY);
  if (npcs && !Array.isArray(npcs.npcs)) throw new Error('NPC レコードが不正');
  const rec = await getAuthoringRecord<DialogueData>(adminDid, ADMIN_WORLD_COL.dialogue, RKEY);
  if (rec && !Array.isArray(rec.scenes)) throw new Error('会話レコードが不正');
  setCharacters(await readCharacters(adminDid));
  setNpcs(npcs?.npcs ?? []);
  return { npcs: npcs?.npcs ?? [], dialogue: rec ? { scenes: rec.scenes } : null };
}

/** 会話を保存する。決まった場面がすべて揃い、話者の NPC が保存済みの NPC にいること (edge と同じ検査)。 */
export async function saveDialogue(agent: Agent, data: DialogueData, npcIds: ReadonlySet<string>): Promise<void> {
  validateDialogue(data);
  assertCharactersExist('dialogue', data);
  const missing = missingDialogueNpc(data, npcIds);
  if (missing) throw new Error(missing);
  await putRecord(agent, ADMIN_WORLD_COL.dialogue, RKEY, { scenes: data.scenes, updatedAt: new Date().toISOString() });
  setDialogue(data);
}

// ─── 人物の名前 (D-CHAR-001) ─────────────────────────────────

/** 保存済みの人物を厳密に読む (無ければ空、読めなければ throw)。適用はしない。 */
async function readCharacters(adminDid: string): Promise<CharacterDef[]> {
  const rec = await getAuthoringRecord<{ characters?: CharacterDef[] }>(adminDid, ADMIN_WORLD_COL.characters, RKEY);
  if (rec && !Array.isArray(rec.characters)) throw new Error('人物レコードが不正');
  return rec?.characters ?? [];
}

/** 人物エディタの読み込み。読めたものを適用して返す (読めなければ throw = 保存させない)。 */
export async function loadCharactersRecord(adminDid: string): Promise<CharacterDef[]> {
  const list = await readCharacters(adminDid);
  setCharacters(list);
  return list;
}

/** 人物を保存する。使われている人物は消させない (edge の PUT と同じ検査)。 */
export async function saveCharacters(agent: Agent, characters: CharacterDef[]): Promise<void> {
  validateCharacters(characters);
  const dangling = danglingRefs('character', characters.map((c) => c.id))[0];
  if (dangling) throw new Error(describeDanglingRef(dangling));
  await putRecord(agent, ADMIN_WORLD_COL.characters, RKEY, { characters, updatedAt: new Date().toISOString() });
  setCharacters(characters);
}

// ─── 宝箱・キラキラ (D-CHEST-001 §7) ─────────────────────────

/** story の編集用の読み込み。NPC エディタと同じ地図・NPC・内部マップに、シナリオと story を厳密に足す
 *  (読めなければ throw = 保存させない。上書きで物語のキーアイテムが消えるのを防ぐ)。 */
export async function loadStoryAuthoringRecords(adminDid: string, isCurrent = () => true) {
  const base = await loadNpcAuthoringRecords(adminDid, isCurrent);
  const scenario = await getAuthoringRecord<{ events?: ScenarioEvent[] }>(adminDid, ADMIN_COL.scenario, RKEY);
  if (scenario && !Array.isArray(scenario.events)) throw new Error('シナリオ レコードが不正');
  const story = await getAuthoringRecord<StoryData>(adminDid, ADMIN_WORLD_COL.story, RKEY);
  if (story && story.placedItems !== undefined && !Array.isArray(story.placedItems)) throw new Error('story レコードが不正');
  if (!isCurrent()) throw new Error('読み込みを取り消しました');
  const events = scenario?.events ?? [];
  setScenario(events);
  setStory(story);
  return { npcs: base.list, world: base.world, events, story: structuredClone(story ?? {}) };
}

/**
 * 置きアイテムだけを差し替えて story を保存する。戦闘と固定モンスターは読んだ値をそのまま書き戻す。
 * 検証は core の validateStory、置いたマスは新しく置いた・動かしたものだけ (edge の PUT と同じ)。
 */
export async function saveStoryPlacedItems(agent: Agent, saved: StoryData, placedItems: PlacedItemDef[], ctx: { world: NpcPlacementWorld; npcs: readonly NpcDef[]; events: readonly ScenarioEvent[] }): Promise<StoryData> {
  const next: StoryData = { ...saved, placedItems };
  validateStory(next, ctx.events);
  const issue = placedItemsSaveIssue(ctx.world, placedItems, saved.placedItems ?? [], ctx.npcs, saved.fieldMonsters ?? []);
  if (issue) throw new Error(issue);
  const { updatedAt: _old, ...rest } = next as StoryData & { updatedAt?: string };
  await putRecord(agent, ADMIN_WORLD_COL.story, RKEY, { ...rest, updatedAt: new Date().toISOString() });
  setStory(next);
  return next;
}
