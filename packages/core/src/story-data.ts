/**
 * **ストーリーの仕組み** (D-STORY-009)。管理者 PDS の `world.story` に置く。
 * 置きアイテム (`placedItems`)・戦闘定義 (`battles`)・固定モンスター (`fieldMonsters`)。
 *
 * 置きアイテム: そのマスで「しらべる」と一度だけ手に入る。形と判定は placed-items (D-CHEST-001)。
 * 付与はすべて edge が権威。
 *
 * 戦闘定義: 敵は 1 種類で `count` 体 (1〜3)。勝てば `winFlag`、負ければ `loseFlag` (任意) を
 * edge が立てる。逃げた・逃げられたはフラグなし (再挑戦できる)。`canFlee: false` は逃げられない戦闘。
 * 固定モンスター: そのマスを踏むと戦闘。requireFlags がそろい winFlag が無いあいだだけ居る。
 *
 * 読み込みは scenario の後 (フラグ数を scenario.setFlags と合わせて数える)。monsters の後なので
 * monsterId の実在も見られる。
 */
import { MONSTERS_BY_ID } from './battle.js';
import { WORLD_MAP_ID } from './map-id.js';
import { MAX_NPC_LINE, type NpcDef } from './npc-data.js';
import { characterTokenIssue } from './character-data.js';
import type { StoryBattleLine } from './battle-state.js';
import type { GameQuestDef } from './quest-data.js';
import { isFlagName, MAX_FLAGS, scenarioEvents, type ScenarioEvent } from './scenario.js';
import { townAt } from './world.js';
import { placedItemIssue, placedRewards, type PlacedItemDef } from './placed-items.js';
import { MAX_RECRUITS, recruitIssue, recruitsFor, type RecruitDef } from './recruits.js';

export * from './placed-items.js';
export * from './recruits.js';

export class StoryDataError extends Error {}

/** ストーリー戦の定義。NPC の altLine.battle・クエストの startBattle・固定モンスターが id で引く。 */
export interface StoryBattleDef {
  id: string;
  monsterId: string;
  /** 同じ敵の数 (1〜3)。 */
  count: number;
  /** 勝ったら立てる (必須)。立っていればもう戦わない。 */
  winFlag: string;
  /** 負けたら立てる (任意)。 */
  loseFlag?: string;
  /** false なら「にげる」を出さない・受け付けない。省略 = true。 */
  canFlee?: boolean;
  /** 台本負け。仲間も出て、全員が倒れたら lose (勝てば winFlag)。負けても素材・パワーは減らず、
   *  その場で全員が起きあがる (edge)。loseFlag 必須・敵は 1 体だけ。 */
  scripted?: boolean;
  /** ターンの終わりに出す地の文 (そばの人物の声など。D-HOMURA-SHOW-001)。 */
  lines?: StoryBattleLine[];
  /** 倒したら同じ戦闘の中で続けて出る敵 (ボスの次の姿)。あいだで休めず、負けたら最初から。
   *  winFlag は最後の敵を倒したときだけ立つ。経験値とドロップも最後の敵のぶんだけ (D-FINALE-LENGTH-001)。 */
  next?: string[];
}

/** 1 つの戦闘で続けて出せる次の姿の上限。 */
export const MAX_STORY_BATTLE_NEXT = 3;

/** ストーリー戦の地の文の上限。 */
export const MAX_STORY_BATTLE_LINES = 8;

/** 固定モンスター: マップのマスに居て、踏むと戦闘になる。 */
export interface FieldMonsterDef {
  id: string;
  mapId: string;
  x: number;
  y: number;
  battleId: string;
  requireFlags?: string[];
  /** true ならマップに敵の絵を出す。 */
  sprite?: boolean;
}

/** world.story の中身 (updatedAt を除く)。 */
export interface StoryData {
  placedItems?: PlacedItemDef[];
  battles?: StoryBattleDef[];
  fieldMonsters?: FieldMonsterDef[];
  /** ギルドで紹介される冒険者 (D-PARTY-001)。 */
  recruits?: RecruitDef[];
}

export interface StoryRecord extends StoryData {
  placedItems: PlacedItemDef[];
  updatedAt: string;
}

/** 宝箱 150 + キラキラ 150 + 既存の spot (D-CHEST-001)。 */
export const MAX_PLACED_ITEMS = 400;
export const MAX_STORY_BATTLES = 200;
export const MAX_FIELD_MONSTERS = 200;

let placed: PlacedItemDef[] = [];
let bySpot = new Map<string, PlacedItemDef>();
let battles: StoryBattleDef[] = [];
let battleById = new Map<string, StoryBattleDef>();
let fieldMonsterList: FieldMonsterDef[] = [];
let fieldMonsterBySpot = new Map<string, FieldMonsterDef>();
let recruitList: RecruitDef[] = [];

const spot = (mapId: string, x: number, y: number) => `${mapId}:${x},${y}`;

/**
 * 出所を合わせたフラグ数 (scenario.setFlags + placedItems[].flag + battles[].winFlag/loseFlag) を
 * MAX_FLAGS と比べる。超えると state 側で古いフラグが切り捨てられ、アイテムを何度も拾えたり
 * ボスが復活したりする。
 */
export function assertStoryFlagTotal(events: readonly ScenarioEvent[], story: StoryData): void {
  const n = storyFlagCount(events, story);
  if (n > MAX_FLAGS) throw new StoryDataError(`フラグが多すぎる (シナリオとストーリーで ${n} > ${MAX_FLAGS})`);
}

/** 出所を合わせたフラグ数 (重複は 1 つ)。管理画面の「フラグ N/500」もこれを出す。 */
export function storyFlagCount(events: readonly ScenarioEvent[], story: StoryData): number {
  return new Set([
    ...events.flatMap((e) => e.setFlags),
    ...(story.placedItems ?? []).flatMap((p) => (p.flag !== undefined ? [p.flag] : [])),
    ...(story.battles ?? []).flatMap((b) => (b.loseFlag ? [b.winFlag, b.loseFlag] : [b.winFlag])),
  ]).size;
}

/** いま読み込まれている story (フラグ数の検証で scenario 側から使う)。 */
export function currentStory(): StoryData {
  return { placedItems: placed, battles, fieldMonsters: fieldMonsterList, recruits: recruitList };
}

function assertFlagList(list: unknown, where: string): void {
  if (list === undefined) return;
  if (!Array.isArray(list)) throw new StoryDataError(`${where}: requireFlags が配列でない`);
  for (const f of list) if (!isFlagName(f)) throw new StoryDataError(`${where}: 条件のフラグ名が不正 (${f})`);
}

function validateBattles(list: readonly StoryBattleDef[]): void {
  if (list.length > MAX_STORY_BATTLES) throw new StoryDataError(`戦闘が多すぎる (${list.length} > ${MAX_STORY_BATTLES})`);
  const ids = new Set<string>();
  for (const b of list) {
    if (!b || typeof b.id !== 'string' || b.id.trim() === '') throw new StoryDataError('戦闘の id が空');
    if (ids.has(b.id)) throw new StoryDataError(`戦闘の id が重複 (${b.id})`);
    ids.add(b.id);
    if (!MONSTERS_BY_ID[b.monsterId]) throw new StoryDataError(`${b.id}: モンスターが存在しない (${b.monsterId})`);
    if (!Number.isInteger(b.count) || b.count < 1 || b.count > 3) throw new StoryDataError(`${b.id}: 敵の数は 1〜3`);
    if (!isFlagName(b.winFlag)) throw new StoryDataError(`${b.id}: 勝利フラグ名が不正 (${b.winFlag})`);
    if (b.loseFlag !== undefined && !isFlagName(b.loseFlag)) throw new StoryDataError(`${b.id}: 敗北フラグ名が不正 (${b.loseFlag})`);
    if (b.canFlee !== undefined && typeof b.canFlee !== 'boolean') throw new StoryDataError(`${b.id}: canFlee が真偽値でない`);
    if (b.scripted !== undefined && typeof b.scripted !== 'boolean') throw new StoryDataError(`${b.id}: scripted が真偽値でない`);
    if (b.scripted && (b.loseFlag === undefined || b.count !== 1)) throw new StoryDataError(`${b.id}: 台本負けは loseFlag 必須・敵は 1 体`);
    if (b.next !== undefined) {
      if (!Array.isArray(b.next) || b.next.length < 1 || b.next.length > MAX_STORY_BATTLE_NEXT) throw new StoryDataError(`${b.id}: 次の姿は 1〜${MAX_STORY_BATTLE_NEXT} 体`);
      for (const id of b.next) if (typeof id !== 'string' || !MONSTERS_BY_ID[id]) throw new StoryDataError(`${b.id}: 次の姿のモンスターが存在しない (${id})`);
      if (b.count !== 1 || b.scripted) throw new StoryDataError(`${b.id}: 次の姿がある戦闘は、敵は 1 体・台本負けなし`);
    }
    if (b.lines !== undefined) {
      if (!Array.isArray(b.lines) || b.lines.length > MAX_STORY_BATTLE_LINES) throw new StoryDataError(`${b.id}: 地の文は ${MAX_STORY_BATTLE_LINES} 行まで`);
      for (const l of b.lines) {
        if (!l || !Number.isInteger(l.turn) || l.turn < 1 || l.turn > 30) throw new StoryDataError(`${b.id}: 地の文のターンは 1〜30`);
        if (typeof l.text !== 'string' || l.text.trim() === '' || l.text.length > MAX_NPC_LINE) throw new StoryDataError(`${b.id}: 地の文が不正 (空 or ${MAX_NPC_LINE} 文字超)`);
        const issue = characterTokenIssue(l.text);
        if (issue) throw new StoryDataError(`${b.id}: 地の文の${issue}`);
      }
    }
  }
}

function validateRecruits(list: readonly RecruitDef[]): void {
  if (!Array.isArray(list)) throw new StoryDataError('冒険者が配列でない');
  if (list.length > MAX_RECRUITS) throw new StoryDataError(`冒険者が多すぎる (${list.length} > ${MAX_RECRUITS})`);
  const ids = new Set<string>();
  for (const r of list) {
    const issue = recruitIssue(r);
    if (issue) throw new StoryDataError(issue);
    if (ids.has(r.id)) throw new StoryDataError(`冒険者の id が重複 (${r.id})`);
    ids.add(r.id);
  }
}

function validateFieldMonsters(list: readonly FieldMonsterDef[], battleIds: ReadonlySet<string>): void {
  if (list.length > MAX_FIELD_MONSTERS) throw new StoryDataError(`固定モンスターが多すぎる (${list.length} > ${MAX_FIELD_MONSTERS})`);
  const ids = new Set<string>();
  const spots = new Set<string>();
  for (const m of list) {
    if (!m || typeof m.id !== 'string' || m.id.trim() === '') throw new StoryDataError('固定モンスターの id が空');
    if (ids.has(m.id)) throw new StoryDataError(`固定モンスターの id が重複 (${m.id})`);
    ids.add(m.id);
    if (typeof m.mapId !== 'string' || m.mapId.trim() === '') throw new StoryDataError(`${m.id}: マップ id が不正`);
    if (!Number.isInteger(m.x) || !Number.isInteger(m.y)) throw new StoryDataError(`${m.id}: 座標が整数でない`);
    if (spots.has(spot(m.mapId, m.x, m.y))) throw new StoryDataError(`${m.id}: 同じマスに 2 体置いている`);
    spots.add(spot(m.mapId, m.x, m.y));
    if (!battleIds.has(m.battleId)) throw new StoryDataError(`${m.id}: 戦闘が存在しない (${m.battleId})`);
    if (m.sprite !== undefined && typeof m.sprite !== 'boolean') throw new StoryDataError(`${m.id}: sprite が真偽値でない`);
    assertFlagList(m.requireFlags, m.id);
  }
}

/**
 * NPC の altLine.battle とクエストの startBattle が指す戦闘が無ければ、その説明を返す。
 * 保存のときだけ見る: story の保存 (参照中の戦闘を消す) と NPC・クエストの保存 (無い戦闘を指す)。
 * 読み込みでは見ない (参照切れで story 全体が消えると、置きアイテムまで消える)。
 */
export function missingStoryBattle(npcs: readonly NpcDef[], quests: readonly GameQuestDef[], battleIds: ReadonlySet<string> = new Set(battleById.keys())): string | null {
  for (const n of npcs) for (const a of n.altLines ?? []) if (a.battle !== undefined && !battleIds.has(a.battle)) return `NPC「${n.name}」のセリフが戦闘「${a.battle}」を参照している (戦闘が存在しない)`;
  for (const q of quests) if (q.startBattle !== undefined && !battleIds.has(q.startBattle)) return `クエスト「${q.title}」が戦闘「${q.startBattle}」を参照している (戦闘が存在しない)`;
  return null;
}

/** 検証する。**壊れた 1 件で全体を落とす**。フラグ数は現行のシナリオと合わせて数える。 */
export function validateStory(story: StoryData | null, events: readonly ScenarioEvent[] = scenarioEvents()): void {
  const next = story?.placedItems ?? [];
  if (next.length > MAX_PLACED_ITEMS) throw new StoryDataError(`置きアイテムが多すぎる (${next.length} > ${MAX_PLACED_ITEMS})`);
  const ids = new Set<string>();
  const spots = new Set<string>();
  for (const p of next) {
    if (!p || typeof p.id !== 'string' || p.id.trim() === '') throw new StoryDataError('置きアイテムの id が空');
    const where = p.id;
    if (ids.has(p.id)) throw new StoryDataError(`id が重複 (${p.id})`);
    ids.add(p.id);
    if (typeof p.mapId !== 'string' || p.mapId.trim() === '') throw new StoryDataError(`${where}: マップ id が不正`);
    if (!Number.isInteger(p.x) || !Number.isInteger(p.y)) throw new StoryDataError(`${where}: 座標が整数でない`);
    // フィールドの町のマスでは しらべるが出ないので、置いても誰も取れない。
    if (p.mapId === WORLD_MAP_ID && townAt(p.x, p.y)) throw new StoryDataError(`${where}: フィールドの町のマスには置けない`);
    if (spots.has(spot(p.mapId, p.x, p.y))) throw new StoryDataError(`${where}: 同じマスに 2 つ置いている`);
    spots.add(spot(p.mapId, p.x, p.y));
    const issue = placedItemIssue(p);
    if (issue) throw new StoryDataError(`${where}: ${issue}`);
    assertFlagList(p.requireFlags, where);
  }
  const nextBattles = story?.battles ?? [];
  validateBattles(nextBattles);
  validateFieldMonsters(story?.fieldMonsters ?? [], new Set(nextBattles.map((b) => b.id)));
  validateRecruits(story?.recruits ?? []);
  assertStoryFlagTotal(events, story ?? {});
}

/** 検証して差し替える。`null` で全解除。 */
export function setStory(story: StoryData | null): void {
  validateStory(story);
  placed = (story?.placedItems ?? []).map((p) => ({ ...p, ...(p.requireFlags ? { requireFlags: [...p.requireFlags] } : {}), ...(p.rewards ? { rewards: placedRewards(p) } : {}) }));
  bySpot = new Map(placed.map((p) => [spot(p.mapId, p.x, p.y), p]));
  battles = (story?.battles ?? []).map((b) => ({ ...b }));
  battleById = new Map(battles.map((b) => [b.id, b]));
  fieldMonsterList = (story?.fieldMonsters ?? []).map((m) => ({ ...m, ...(m.requireFlags ? { requireFlags: [...m.requireFlags] } : {}) }));
  fieldMonsterBySpot = new Map(fieldMonsterList.map((m) => [spot(m.mapId, m.x, m.y), m]));
  recruitList = (story?.recruits ?? []).map((r) => ({ ...r, ...(r.requireFlags ? { requireFlags: [...r.requireFlags] } : {}) }));
}

export function recruits(): readonly RecruitDef[] {
  return recruitList;
}

export function recruitById(id: string): RecruitDef | undefined {
  return recruitList.find((r) => r.id === id);
}

/** そのギルドの受付が、いま紹介できる冒険者。 */
export function recruitsAt(guild: string, flags: readonly string[]): RecruitDef[] {
  return recruitsFor(recruitList, guild, flags);
}

export function placedItems(): readonly PlacedItemDef[] {
  return placed;
}

/** そのマスの置きアイテム (取得済みかどうかは見ない)。 */
export function placedItemAt(mapId: string, x: number, y: number): PlacedItemDef | undefined {
  return bySpot.get(spot(mapId, x, y));
}

export function storyBattles(): readonly StoryBattleDef[] {
  return battles;
}

export function storyBattleById(id: string): StoryBattleDef | undefined {
  return battleById.get(id);
}

export function fieldMonsters(): readonly FieldMonsterDef[] {
  return fieldMonsterList;
}

/** そのマスの固定モンスター (居るかどうかは見ない)。 */
export function fieldMonsterAt(mapId: string, x: number, y: number): FieldMonsterDef | undefined {
  return fieldMonsterBySpot.get(spot(mapId, x, y));
}

/**
 * ストーリー戦の決着で立てるフラグ。勝ちは winFlag、負けは loseFlag (あれば)。
 * 逃げた・逃げられたは何も立てない (再挑戦できる)。
 */
export function flagsAfterStoryBattle(battle: Pick<StoryBattleDef, 'winFlag' | 'loseFlag'>, decision: string, flags: readonly string[]): string[] {
  const add = decision === 'win' ? battle.winFlag : decision === 'lose' ? battle.loseFlag : undefined;
  if (!add || flags.includes(add)) return [...flags];
  return [...flags, add].slice(-MAX_FLAGS);
}

/** その戦闘をいま始められるか: 条件のフラグがそろい、まだ勝っていない。台本負けは負けたあとも閉じる (一度きり。D-STORY-X-001)。 */
export function storyBattleOpen(def: StoryBattleDef, requireFlags: readonly string[] | undefined, flags: readonly string[]): boolean {
  if (def.scripted && def.loseFlag && flags.includes(def.loseFlag)) return false;
  return !flags.includes(def.winFlag) && (requireFlags ?? []).every((f) => flags.includes(f));
}
