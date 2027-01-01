/**
 * **節目** (D-BOOKMARK-001)。dev で「ここまで進んだ状態」に移って試すための一覧。
 *
 * 中身は管理データ `world.bookmarks` に置く (話の中身を含むのでリポジトリには書かない)。ふだんの読み込み
 * (loadAdminWorld) には入れず、節目の道 (edge の bookmark-route) が使うときだけ読む。
 */
import { partyCapacityOfRank, ADVENTURER_RANKS } from './adventurer-rank.js';
import { BOND_TUNING } from './bond.js';
import { EQUIPMENT_BY_ID, type EquipSlot } from './equipment.js';
import { GEAR_GRADES } from './gear-ladder.js';
import { interiorById, walkableIn } from './interior.js';
import { ITEMS } from './battle-monsters.js';
import { jobGradeSet } from './job-shop-set.js';
import { WORLD_MAP_ID } from './map-id.js';
import type { HeroClass } from './novice.js';
import { gameQuestById } from './quest-data.js';
import { jobXpCurveFor } from './quest.js';
import { generatedRecruitId, xpForAllyLevel, type PartyRecruit } from './recruit-gacha.js';
import { MAX_RECRUIT_LINE, MAX_RECRUIT_NAME } from './recruits.js';
import { isFlagName, MAX_FLAGS } from './scenario.js';
import { isArchetype, type Archetype } from './types.js';
import { isWalkableAt, townAt } from './world.js';

/** openedSpots の上限。置きアイテムの上限 (400) より大きいので、普段は溢れない。 */
export const MAX_OPENED_SPOTS = 600;

export interface BookmarkAlly { name: string; archetype: Archetype; line: string }

export interface BookmarkDef {
  id: string;
  name: string;
  description: string;
  /** 主人公と仲間のジョブ Lv。 */
  level: number;
  /** 装備の段 (1〜6)。全員がその段の職の 1 式を着る。 */
  gearGrade: number;
  allies: BookmarkAlly[];
  flags: string[];
  questsDone: string[];
  activeQuests: Array<{ id: string; progress: number }>;
  /** 大事なもの (id → 個数)。 */
  keyItems: Record<string, number>;
  /** 開けた宝箱・取ったキラキラの id。 */
  openedSpots: string[];
  position: { mapId?: string; x: number; y: number };
  lastTown: { x: number; y: number };
  adventurerRank: number;
  /** 仲間とのきずな (全員同じ)。0 だと「さくせん」「めいれい」が使えない (D-PARTY-004)。 */
  bond: number;
  battleWins: number;
  power: number;
  /** どうぐ (id → 個数)。 */
  items: Record<string, number>;
}

export interface BookmarksRecord { bookmarks: BookmarkDef[] }

export class BookmarkError extends Error {}

const ID_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;
const isCount = (v: unknown, min = 0): v is number => Number.isInteger(v) && (v as number) >= min;
const isText = (v: unknown, max: number): boolean => typeof v === 'string' && v.trim() !== '' && v.length <= max;
const isPoint = (p: unknown): boolean => !!p && typeof p === 'object' && Number.isInteger((p as { x?: unknown }).x) && Number.isInteger((p as { y?: unknown }).y);
const isCounts = (v: unknown): boolean => !!v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every((n) => isCount(n, 1));
const idsIssue = (label: string, v: unknown): string | null =>
  !Array.isArray(v) || !v.every((s) => typeof s === 'string' && s !== '') ? `${label}が文字列の並びでない`
    : new Set(v).size !== v.length ? `${label}が重複している` : null;

function bookmarkIssue(b: BookmarkDef): string | null {
  if (!isText(b.name, 40)) return '表示名は 1〜40 字';
  if (!isText(b.description, 200)) return '説明は 1〜200 字';
  const top = jobXpCurveFor('warrior').at(-1)![0];
  if (!isCount(b.level, 1) || b.level > top) return `Lv は 1〜${top}`;
  if (!(GEAR_GRADES as readonly number[]).includes(b.gearGrade)) return '装備の段は 1〜6';
  if (!isCount(b.adventurerRank, 1) || b.adventurerRank > ADVENTURER_RANKS.length) return `ランクは 1〜${ADVENTURER_RANKS.length}`;
  if (!Array.isArray(b.allies)) return '仲間が並びでない';
  if (b.allies.length + 1 > partyCapacityOfRank(b.adventurerRank)) return `ランク ${b.adventurerRank} で連れていける人数を超えている`;
  for (const a of b.allies) {
    if (!isArchetype(a?.archetype)) return `仲間の職が不正 (${String(a?.archetype)})`;
    if (!isText(a.name, MAX_RECRUIT_NAME) || !isText(a.line, MAX_RECRUIT_LINE)) return '仲間の名前・ひとことが不正';
  }
  const ids = idsIssue('フラグ', b.flags) ?? idsIssue('済んだ依頼', b.questsDone) ?? idsIssue('取った場所', b.openedSpots);
  if (ids) return ids;
  const badFlag = b.flags.find((f) => !isFlagName(f));
  if (badFlag !== undefined) return `フラグ名が不正 (${badFlag})`;
  // 黙って切り捨てると、落ちたフラグのイベントがもう一度起きる。
  if (b.flags.length > MAX_FLAGS) return `フラグが多すぎる (${b.flags.length} > ${MAX_FLAGS})`;
  if (b.openedSpots.length > MAX_OPENED_SPOTS) return `取った場所が多すぎる (${b.openedSpots.length} > ${MAX_OPENED_SPOTS})`;
  if (!Array.isArray(b.activeQuests) || !b.activeQuests.every((q) => typeof q?.id === 'string' && isCount(q.progress))) return '受注中の依頼が不正';
  const active = idsIssue('受注中の依頼', b.activeQuests.map((q) => q.id));
  if (active) return active;
  if (b.activeQuests.some((q) => b.questsDone.includes(q.id))) return '受注中の依頼が済んだ依頼にもある';
  if (!isCounts(b.keyItems) || !isCounts(b.items)) return '大事なもの・どうぐの個数は 1 以上の整数';
  if (!isPoint(b.position) || (b.position.mapId !== undefined && typeof b.position.mapId !== 'string')) return '位置が不正';
  if (!isPoint(b.lastTown)) return '最後の町が不正';
  if (!isCount(b.bond) || b.bond > BOND_TUNING.max) return `きずなは 0〜${BOND_TUNING.max} の整数`;
  if (!isCount(b.battleWins)) return '勝った回数は 0 以上の整数';
  if (!isCount(b.power)) return 'パワーは 0 以上の整数';
  return null;
}

/** 一覧の形を確かめる (だめなら BookmarkError)。ワールドのほかのデータは見ない。 */
export function validateBookmarks(list: unknown): asserts list is BookmarkDef[] {
  if (!Array.isArray(list)) throw new BookmarkError('bookmarks が並びでない');
  const seen = new Set<string>();
  for (const b of list as BookmarkDef[]) {
    if (!b || typeof b !== 'object' || typeof b.id !== 'string' || !ID_RE.test(b.id)) throw new BookmarkError('節目の id は英小文字・数字・ハイフンで 48 字まで');
    if (seen.has(b.id)) throw new BookmarkError(`節目の id が重複している (${b.id})`);
    seen.add(b.id);
    const issue = bookmarkIssue(b);
    if (issue) throw new BookmarkError(`${b.id}: ${issue}`);
  }
}

/** いまのワールドの依頼・どうぐ・地図に合うか。合わなければ理由。 */
export function bookmarkWorldIssue(b: BookmarkDef): string | null {
  const quest = [...b.questsDone, ...b.activeQuests.map((q) => q.id)].find((id) => !gameQuestById(id));
  if (quest) return `${b.id}: 依頼「${quest}」が無い`;
  const item = [...Object.keys(b.keyItems), ...Object.keys(b.items)].find((id) => !ITEMS[id]);
  if (item) return `${b.id}: どうぐ「${item}」が無い`;
  const mapId = b.position.mapId ?? WORLD_MAP_ID;
  if (mapId !== WORLD_MAP_ID && !interiorById(mapId)) return `${b.id}: マップ「${mapId}」が無い`;
  if (!walkableIn(mapId, b.position.x, b.position.y, isWalkableAt)) return `${b.id}: 位置 (${b.position.x}, ${b.position.y}) は歩けない`;
  if (!townAt(b.lastTown.x, b.lastTown.y)) return `${b.id}: 最後の町 (${b.lastTown.x}, ${b.lastTown.y}) に町が無い`;
  return null;
}

type WornGear = Partial<Record<EquipSlot, { id: string; level: number }>>;

/** edge の GameState のうち、節目が決める部分 (ほかの欄は edge が足す)。 */
export interface BookmarkProgress {
  power: number;
  jobXp: Record<string, number>;
  materials: Record<string, number>;
  gearSel: WornGear;
  pieces: Array<{ rkey: string; itemId: string; level: number }>;
  party?: { ids: string[]; members: PartyRecruit[]; gear: Record<string, WornGear>; bond?: Record<string, number> };
  x: number;
  y: number;
  mapId?: string;
  lastTown: { x: number; y: number };
  flags: string[];
  openedSpots: string[];
  activeQuests: Array<{ id: string; progress: number }>;
  questsDone: string[];
  battleWins: number;
  adventurerRank: number;
}

/** 節目 → 進み具合。同じ入力なら何度呼んでも同じ結果 (CAS のやり直しで呼ばれる)。 */
export function bookmarkProgress(b: BookmarkDef, hero: HeroClass): BookmarkProgress {
  validateBookmarks([b]);
  const pieces: BookmarkProgress['pieces'] = [];
  // 着る人ごとに 1 つずつ持たせる (同じ品を 2 人で着ると party-gear の assertNotOverWorn が断る)。
  const dress = (job: HeroClass, who: string): WornGear => {
    const worn: WornGear = {};
    for (const itemId of jobGradeSet(job, b.gearGrade)) {
      const slot = EQUIPMENT_BY_ID[itemId]!.slot;
      worn[slot] = { id: itemId, level: 0 };
      pieces.push({ rkey: `bm-${b.id}-${who}-${slot}`, itemId, level: 0 });
    }
    return worn;
  };
  const gearSel = dress(hero, 'hero');
  const members = b.allies.map((a, i): PartyRecruit => ({
    id: generatedRecruitId('bookmark', b.id, 0, i), name: a.name, archetype: a.archetype, star: 3, minLevel: 1, line: a.line, xp: xpForAllyLevel(a.archetype, b.level),
  }));
  const gear = Object.fromEntries(members.map((m, i) => [m.id, dress(m.archetype, `ally${i}`)]));
  const materials = { ...b.items };
  for (const [id, n] of Object.entries(b.keyItems)) materials[id] = (materials[id] ?? 0) + n;
  return {
    power: b.power,
    jobXp: { [hero]: xpForAllyLevel(hero as Archetype, b.level) },
    materials, gearSel, pieces,
    ...(members.length ? { party: { ids: members.map((m) => m.id), members, gear, ...(b.bond > 0 ? { bond: Object.fromEntries(members.map((m) => [m.id, b.bond])) } : {}) } } : {}),
    x: b.position.x, y: b.position.y,
    ...(b.position.mapId && b.position.mapId !== WORLD_MAP_ID ? { mapId: b.position.mapId } : {}),
    lastTown: { x: b.lastTown.x, y: b.lastTown.y },
    flags: [...b.flags], openedSpots: [...b.openedSpots], activeQuests: b.activeQuests.map((q) => ({ id: q.id, progress: q.progress })), questsDone: [...b.questsDone],
    battleWins: b.battleWins, adventurerRank: b.adventurerRank,
  };
}
