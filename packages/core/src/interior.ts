/**
 * **内部マップ** (#424)。街の中・城・ダンジョンを、フィールドとは別のマップ空間に持つ。
 *
 * ## なぜマップ空間を分けるか (案 A)
 *
 * 1024×1024 のフィールドの空き地に内部を描き込む案 (DQ1 方式) もあったが、
 * **マップ空間の分離**を採った。内部の広さがフィールドの地形配置に
 * 縛られず、「城の中だけ危険度を上げる」「同じ間取りを複数の街で使う」も後から効く。
 *
 * ## 位置は `(mapId, x, y)` の 3 つ組
 *
 * `mapId` は `'world'` (フィールド) か内部マップの id。**省略 = 'world'** として
 * 既存の位置 (GameState.x/y・位置トークン) を無移行で通す。
 *
 * ## ゲート (出入口)
 *
 * 「入口タイルを踏んだら別マップの出口へ移る」という対応表を別に持つ。地形に
 * 埋め込まないのは、**同じ絵のパーツを複数の入口に使う**ため (城のパーツを 2 つ
 * 置いたら 2 つとも同じ城に入る、では困る)。
 *
 * 移動判定と遷移は **edge が権威** (docs/21)。web も同じ表を読む — 片方だけが
 * ゲートを知っていると「画面では入れるのにサーバーが弾く」になる。
 */
import type { Terrain } from './world.js';
import { isWalkable } from './world.js';
import { BASE_PALETTE, partWalkable as worldPartWalkable, worldParts, type WorldPart } from './world-map.js';
import { assertItemRequirements, isFlagName, itemsSatisfied, type ItemRequirement } from './scenario.js';
import { ITEMS } from './battle.js';
import { townAt } from './world.js';
import { npcAt } from './npc-data.js';
import { WORLD_MAP_ID } from './map-id.js';
import { characterTokenIssue } from './character-data.js';
import { CASINO_GAMES, type CasinoGame } from './casino-data.js';

export { WORLD_MAP_ID };

export class InteriorError extends Error {}

export interface InteriorMap {
  /** 一意な id (ゲートの参照先)。 */
  id: string;
  /** 表示名 (「ふたばの村」「魔王の城 1F」など)。 */
  name: string;
  /** 一辺のタイル数 (正方形)。フィールドと違い小さい。 */
  size: number;
  /** タイル (1 バイト = パーツ index)。長さは size×size。 */
  tiles: Uint8Array;
  /** パーツ表。省略時はフィールドのパーツ表を使う (絵と通行判定を共用する)。 */
  parts?: WorldPart[];
  /**
   * **外側の絵** (D-CASTLE-002)。マップの範囲外のマスに描くパーツの番号 (`parts`、無ければフィールドのパーツ表)。
   * 歩けないパーツだけ。省略 = 山。見た目だけで、範囲外が歩けないことと `exitTo` は変わらない。
   */
  outside?: number;
  /** 遭遇の危険度 tier。**省略 = 敵が出ない** (街の中・城の広間)。 */
  encounterTier?: number;
  /**
   * **宿屋** (#424)。そのマスに入ると、あおぞらパワーを払って全回復する。
   *
   * 街の中に入れるようにすると、フィールドの街タイルはゲートに使われて
   * 「入るだけで回復」が働かなくなる。回復の場所を村の中に置き直すのが宿屋で、
   * **有料**にしてタダの回復をやめる。
   *
   * `kind: 'onsen'` は**温泉** (D-ONSEN-001)。回復の決まりは宿屋と同じで、聞き方と場面だけが違う。省略 = 宿屋。
   */
  inn?: { x: number; y: number; price: number; name?: string; kind?: 'onsen' };
  /** **ほこら** (D-REVIVE-001)。話すと、倒れた仲間をみんな起こす (パワーを払う)。宿屋では起きない。 */
  shrine?: { x: number; y: number; price: number; name?: string };
  /**
   * **なんでも屋** (#424)。そのマスに入ると店が開く。
   *
   * 品揃えと値段は**フィールドの街の座標**から決まる (townShopStock) ので、
   * どの街の店かを `town` で指す。村の中に居ても、その街の店として買える。
   */
  shop?: { x: number; y: number; town: { x: number; y: number }; name?: string };
  /**
   * **端まで歩いたら出る先** (#626)。壁で囲って出口 1 マスを探させるより、
   * どの端からでも外に出られるほうがストレスが無い。
   *
   * 指定すると、マップの外へ 1 歩踏み出した時点でここへ移る。省略時は端が壁
   * (外へ出られない = 出入りはゲートだけ)。
   */
  exitTo?: { mapId: string; x: number; y: number };
  /**
   * **カジノ** (D-CASINO-001)。両替・景品・ゲームの台のマスに立つと画面が開く。
   * town はレースに出るモンスターの地方 (なんでも屋の town と同じ考え方)。
   */
  casino?: InteriorCasino;
}

export interface InteriorCasino {
  town: { x: number; y: number };
  exchange: { x: number; y: number };
  prize: { x: number; y: number };
  games: Array<{ x: number; y: number; game: CasinoGame }>;
}

/** カジノのマスの種類。 */
export type CasinoSpot = { kind: 'exchange' } | { kind: 'prize' } | { kind: 'game'; game: CasinoGame };

/** 出入口 1 つ。踏んだ瞬間に `to` へ移る (一方通行。往復は 2 本書く)。 */
export interface Gate {
  from: { mapId: string; x: number; y: number };
  to: { mapId: string; x: number; y: number };
  /**
   * **通れるようになる進行フラグ** (#426)。すべて立つまで踏んでも移動しない。
   * 「城の門は王の許しが出るまで開かない」「魔王の城は終盤まで入れない」を書く手段。
   * 判定は edge が権威 (client がフラグを自己申告しても通らない)。
   */
  requireFlags?: string[];
  /** **通るのに要る持ち物** (#426)。「かぎを持っていれば開く」をフラグ無しで書ける。 */
  requireItems?: ItemRequirement[];
  /**
   * **通れないときに出すことば** (#426)。省略時は既定の一文。
   * 「門番が とおせんぼしている」「まだ 王の ゆるしが ない」のように、
   * その場所ごとの理由を書けるようにする (どこも同じ一文だと理由が伝わらない)。
   */
  lockedNotice?: string;
}

/** 施錠中のゲートで出す既定のことば (lockedNotice 省略時)。 */
export const DEFAULT_GATE_LOCKED_NOTICE = 'まだここは通れない…';
/** ことばの最大長 (DQ の窓に収まる範囲。NPC のセリフと揃える)。 */
export const MAX_GATE_NOTICE = 120;

export interface InteriorsRecord {
  interiors: Array<Omit<InteriorMap, 'tiles'> & { gz: string }>;
  gates: Gate[];
  updatedAt: string;
}

/** 内部マップの一辺の上限 (レコードサイズと編集のしやすさの現実的な範囲)。 */
export const MAX_INTERIOR_SIZE = 128;
export const MAX_INTERIORS = 100;
export const MAX_GATES = 500;
/** 宿代の上限 (打ち間違いで経済を壊さない)。 */
export const MAX_INN_PRICE = 100;
/** ほこらの おそなえ (パワー) の上限 (D-REVIVE-001)。 */
export const MAX_SHRINE_PRICE = 500;

let interiors = new Map<string, InteriorMap>();
let gates = new Map<string, Gate>();

const gateKey = (mapId: string, x: number, y: number) => `${mapId}:${x},${y}`;

/**
 * 内部マップとゲートを差し替える。`null` で全解除。
 * **壊れた 1 件で全体を落とす** (部分適用しない。他エディタと同じ流儀)。
 */
export function setInteriors(list: readonly InteriorMap[] | null, gateList: readonly Gate[] | null): void {
  const nextMaps = new Map<string, InteriorMap>();
  for (const m of list ?? []) {
    const where = m?.id ?? '(id なし)';
    if (!m || typeof m.id !== 'string' || m.id.trim() === '') throw new InteriorError('内部マップの id が空');
    if (m.id === WORLD_MAP_ID) throw new InteriorError(`id に ${WORLD_MAP_ID} は使えない (フィールドの予約語)`);
    if (nextMaps.has(m.id)) throw new InteriorError(`内部マップの id が重複 (${m.id})`);
    if (typeof m.name !== 'string' || m.name.trim() === '') throw new InteriorError(`${where}: 名前が空`);
    for (const t of [m.name, m.inn?.name ?? '', m.shop?.name ?? '', m.shrine?.name ?? '']) { const issue = characterTokenIssue(t); if (issue) throw new InteriorError(`${where}: 名前の${issue}`); }
    if (!Number.isInteger(m.size) || m.size < 4 || m.size > MAX_INTERIOR_SIZE) {
      throw new InteriorError(`${where}: おおきさは 4〜${MAX_INTERIOR_SIZE}`);
    }
    if (!(m.tiles instanceof Uint8Array) || m.tiles.length !== m.size * m.size) {
      throw new InteriorError(`${where}: タイル数が合わない (${m.tiles?.length} ≠ ${m.size}×${m.size})`);
    }
    if (m.encounterTier !== undefined && (!Number.isInteger(m.encounterTier) || m.encounterTier < 1 || m.encounterTier > 8)) {
      throw new InteriorError(`${where}: 危険度は 1〜8 (省略で敵が出ない)`);
    }
    if (m.outside !== undefined && !isInteriorOutsidePart(m, m.outside)) {
      throw new InteriorError(`${where}: 外側の絵は、このマップの歩けないパーツの番号で指定する (${String(m.outside)})`);
    }
    for (const [label, spot] of [[innFacility(m.inn), m.inn], ['なんでも屋', m.shop], ['ほこら', m.shrine]] as const) {
      if (!spot) continue;
      if (!Number.isInteger(spot.x) || !Number.isInteger(spot.y) || spot.x < 0 || spot.y < 0 || spot.x >= m.size || spot.y >= m.size) {
        throw new InteriorError(`${where}: ${label}がマップの外にある`);
      }
      // **歩けないマスの入口は永久に使えない。** 壁の上に置いても誰も踏めない。
      if (!interiorWalkableAt(m, spot.x, spot.y)) throw new InteriorError(`${where}: ${label}が歩けないマスにある`);
    }
    if (m.exitTo) {
      const e = m.exitTo;
      if (typeof e.mapId !== 'string' || !Number.isInteger(e.x) || !Number.isInteger(e.y)) {
        throw new InteriorError(`${where}: 出る先の座標が不正`);
      }
      // 行き先が消えていると、端に着いた瞬間にどこにも居ない状態になる。
      if (e.mapId !== WORLD_MAP_ID && !nextMaps.has(e.mapId)) {
        throw new InteriorError(`${where}: 出る先の内部マップが存在しない (${e.mapId})`);
      }
    }
    if (m.shop && !townAt(m.shop.town.x, m.shop.town.y)) {
      throw new InteriorError(`${where}: なんでも屋の街が存在しない (${m.shop.town.x}, ${m.shop.town.y})`);
    }
    if (m.casino) assertInteriorCasino(m, where);
    if (m.inn) {
      if (m.inn.kind !== undefined && m.inn.kind !== 'onsen') throw new InteriorError(`${where}: 宿屋の種類 "${String(m.inn.kind)}" が不正 (温泉は onsen、宿屋は省略)`);
      if (!Number.isInteger(m.inn.price) || m.inn.price < 0 || m.inn.price > MAX_INN_PRICE) {
        throw new InteriorError(`${where}: 宿代は 0〜${MAX_INN_PRICE}`);
      }
    }
    if (m.shrine && (!Number.isInteger(m.shrine.price) || m.shrine.price < 0 || m.shrine.price > MAX_SHRINE_PRICE)) {
      throw new InteriorError(`${where}: ほこらの おそなえは 0〜${MAX_SHRINE_PRICE}`);
    }
    nextMaps.set(m.id, { ...m, tiles: new Uint8Array(m.tiles), ...(m.parts ? { parts: m.parts.map((p) => ({ ...p })) } : {}), ...(m.inn ? { inn: { ...m.inn } } : {}), ...(m.shrine ? { shrine: { ...m.shrine } } : {}), ...(m.shop ? { shop: { ...m.shop, town: { ...m.shop.town } } } : {}), ...(m.exitTo ? { exitTo: { ...m.exitTo } } : {}), ...(m.casino ? { casino: structuredClone(m.casino) } : {}) });
  }
  if (nextMaps.size > MAX_INTERIORS) throw new InteriorError(`内部マップが多すぎる (${nextMaps.size} > ${MAX_INTERIORS})`);

  const nextGates = new Map<string, Gate>();
  for (const g of gateList ?? []) {
    const where = g ? `(${g.from?.mapId} ${g.from?.x},${g.from?.y})` : '(空)';
    if (!g?.from || !g.to) throw new InteriorError(`ゲートの形が不正 ${where}`);
    for (const p of [g.from, g.to]) {
      if (typeof p.mapId !== 'string' || !Number.isInteger(p.x) || !Number.isInteger(p.y)) {
        throw new InteriorError(`ゲートの座標が不正 ${where}`);
      }
      // **行き先の実在を確かめる。** 存在しない内部マップへのゲートを踏むと、
      // その場から出られなくなる (どこにも居ない状態になる)。
      if (p.mapId !== WORLD_MAP_ID && !nextMaps.has(p.mapId)) {
        throw new InteriorError(`${where}: 内部マップが存在しない (${p.mapId})`);
      }
      if (p.mapId !== WORLD_MAP_ID) {
        const m = nextMaps.get(p.mapId)!;
        if (p.x < 0 || p.y < 0 || p.x >= m.size || p.y >= m.size) {
          throw new InteriorError(`${where}: ${p.mapId} の外を指している (${p.x}, ${p.y})`);
        }
      }
    }
    // **入口タイルが歩けないとそのゲートは永久に踏めない。** ゲートは通行判定の後に
    // 見る設計なので、壁の上のゲートは「入ったら出られない一方通行の罠」になる
    // (エディタの既定値が実際に壁を指していた。レビュー ★★★)。
    // フィールド側は地図の読み込み状況に依存するのでここでは見ない (内部だけ検証)。
    if (g.from.mapId !== WORLD_MAP_ID) {
      const fm = nextMaps.get(g.from.mapId);
      if (!fm) throw new InteriorError(`${where}: 入口の内部マップが存在しない (${g.from.mapId})`);
      if (!interiorWalkableAt(fm, g.from.x, g.from.y)) {
        throw new InteriorError(`${where}: 入口が歩けないマス (壁の上のゲートは踏めない)`);
      }
    }
    if (g.lockedNotice !== undefined && (typeof g.lockedNotice !== 'string' || g.lockedNotice.trim() === '' || g.lockedNotice.length > MAX_GATE_NOTICE)) {
      throw new InteriorError(`${where}: 通れないときのことばが不正 (${MAX_GATE_NOTICE} 文字まで)`);
    }
    assertItemRequirements(g.requireItems, where, (id) => !!ITEMS[id]);
    for (const f of g.requireFlags ?? []) {
      // シナリオ側と同じ書式で弾く (#426/#545)。typo したフラグは永久に立たないので、
      // そのゲートは二度と開かない = そのエリアへ入れないまま気づけない。
      if (!isFlagName(f)) throw new InteriorError(`${where}: 解禁フラグ名が不正 (${f})`);
    }
    const k = gateKey(g.from.mapId, g.from.x, g.from.y);
    // 同じマスに 2 つのゲートがあると、踏んだときどちらへ行くのか決められない。
    if (nextGates.has(k)) throw new InteriorError(`同じマスにゲートが重複 ${where}`);
    nextGates.set(k, { from: { ...g.from }, to: { ...g.to }, ...(g.requireFlags ? { requireFlags: [...g.requireFlags] } : {}), ...(g.requireItems ? { requireItems: g.requireItems.map((r) => ({ ...r })) } : {}), ...(g.lockedNotice ? { lockedNotice: g.lockedNotice } : {}) });
  }
  if (nextGates.size > MAX_GATES) throw new InteriorError(`ゲートが多すぎる (${nextGates.size} > ${MAX_GATES})`);

  interiors = nextMaps;
  gates = nextGates;
}

/** 内部マップ (無ければ undefined = フィールド扱い)。 */
export function interiorById(id: string): InteriorMap | undefined {
  return interiors.get(id);
}

/** 全内部マップ (エディタ用)。 */
export function allInteriors(): readonly InteriorMap[] {
  return [...interiors.values()];
}

/** 全ゲート (エディタ用)。 */
export function allGates(): readonly Gate[] {
  return [...gates.values()];
}

/**
 * そのゲートが今のフラグで通れるか (#426)。フラグ指定が無ければ常に通れる。
 * **edge と web が同じ判定を共有する** — 片方だけだと「画面では入れるのに弾かれる」。
 */
export function gateOpen(gate: Gate, flags: readonly string[], materials: Readonly<Record<string, number>> = {}): boolean {
  return (gate.requireFlags ?? []).every((f) => flags.includes(f)) && itemsSatisfied(gate.requireItems, materials);
}

/** 何らかの条件で施錠されているゲートか (条件が無ければ state を読む必要がない)。 */
export function gateHasLock(gate: Gate): boolean {
  return (gate.requireFlags?.length ?? 0) > 0 || (gate.requireItems?.length ?? 0) > 0;
}

/** 施錠中に出すことば (エディタで書いたもの → 既定)。edge と web が同じ文言を使う。 */
export function gateLockedNotice(gate: Gate): string {
  return gate.lockedNotice ?? DEFAULT_GATE_LOCKED_NOTICE;
}

/** そのマスのゲート (無ければ undefined)。移動の権威判定と web の描画が共有する。 */
export function gateAt(mapId: string, x: number, y: number): Gate | undefined {
  return gates.get(gateKey(mapId, x, y));
}

/** 宿屋か温泉か (D-ONSEN-001)。 */
export const innFacility = (inn: InteriorMap['inn']): '宿屋' | '温泉' => (inn?.kind === 'onsen' ? '温泉' : '宿屋');

/** そのマスが宿屋 (温泉も) か (無ければ undefined)。移動の権威判定が使う。 */
export function innAt(mapId: string, x: number, y: number): NonNullable<InteriorMap['inn']> | undefined {
  const m = interiors.get(mapId);
  if (!m?.inn) return undefined;
  return m.inn.x === x && m.inn.y === y ? m.inn : undefined;
}

/** そのマスがほこらか (無ければ undefined。D-REVIVE-001)。 */
export function shrineAt(mapId: string, x: number, y: number): NonNullable<InteriorMap['shrine']> | undefined {
  const s = interiors.get(mapId)?.shrine;
  return s && s.x === x && s.y === y ? s : undefined;
}

/**
 * **端から出る先** (#626)。マップの外へ踏み出したときだけ返す (中を歩く分には undefined)。
 * edge と web が同じ判断をする — 片方だけだと「歩けたのに弾かれる」。
 */
export function interiorExitFor(map: InteriorMap, x: number, y: number): InteriorMap['exitTo'] {
  if (!map.exitTo) return undefined;
  const outside = x < 0 || y < 0 || x >= map.size || y >= map.size;
  return outside ? map.exitTo : undefined;
}

/** そのマスがなんでも屋か (無ければ undefined)。品揃えは指す街のもの。 */
export function interiorShopAt(mapId: string, x: number, y: number): NonNullable<InteriorMap['shop']> | undefined {
  const m = interiors.get(mapId);
  if (!m?.shop) return undefined;
  return m.shop.x === x && m.shop.y === y ? m.shop : undefined;
}

/** カジノのマスの検証 (D-CASINO-001)。マップの中・歩けるマス・重ならない・街が実在する。 */
function assertInteriorCasino(m: InteriorMap, where: string): void {
  const c = m.casino!;
  if (!c.town || !townAt(c.town.x, c.town.y)) throw new InteriorError(`${where}: カジノの街が存在しない`);
  if (!Array.isArray(c.games)) throw new InteriorError(`${where}: カジノの台が不正`);
  const seen = new Set<string>();
  for (const [label, spot] of [['両替', c.exchange], ['景品', c.prize], ...c.games.map((g) => [`台 (${g?.game})`, g] as const)] as const) {
    if (!spot || !Number.isInteger(spot.x) || !Number.isInteger(spot.y) || spot.x < 0 || spot.y < 0 || spot.x >= m.size || spot.y >= m.size) {
      throw new InteriorError(`${where}: カジノの${label}がマップの外にある`);
    }
    if (!interiorWalkableAt(m, spot.x, spot.y)) throw new InteriorError(`${where}: カジノの${label}が歩けないマスにある`);
    if (seen.has(`${spot.x},${spot.y}`)) throw new InteriorError(`${where}: カジノの${label}がほかのマスと重なる`);
    seen.add(`${spot.x},${spot.y}`);
  }
  for (const g of c.games) if (!CASINO_GAMES.includes(g.game)) throw new InteriorError(`${where}: カジノのゲームが不正 (${g.game})`);
}

/** そのマスのカジノの施設 (無ければ undefined)。edge の位置の確かめと web の画面が共有する。 */
export function casinoSpotAt(mapId: string, x: number, y: number): CasinoSpot | undefined {
  const c = interiors.get(mapId)?.casino;
  if (!c) return undefined;
  if (c.exchange.x === x && c.exchange.y === y) return { kind: 'exchange' };
  if (c.prize.x === x && c.prize.y === y) return { kind: 'prize' };
  const g = c.games.find((s) => s.x === x && s.y === y);
  return g ? { kind: 'game', game: g.game } : undefined;
}

/** その内部マップのカジノのマス (両替・景品・台) の一覧。床の印 (D-EARLY-002) を描くのに使う。カジノが無ければ空。 */
export function casinoSpots(mapId: string): Array<{ x: number; y: number; spot: CasinoSpot }> {
  const c = interiors.get(mapId)?.casino;
  if (!c) return [];
  return [
    { x: c.exchange.x, y: c.exchange.y, spot: { kind: 'exchange' } },
    { x: c.prize.x, y: c.prize.y, spot: { kind: 'prize' } },
    ...c.games.map((g) => ({ x: g.x, y: g.y, spot: { kind: 'game', game: g.game } as CasinoSpot })),
  ];
}

/**
 * **歩けないマスにぶつかったときのヒント** (I-06)。カジノのマスは台・カウンターの手前の床にあり、
 * 台そのものを押しても開かない (宿屋・なんでも屋の扉と同じく、マスに立つと開く)。
 * ぶつかったマスのとなりにカジノのマスがあれば、前に立てばよいと伝える。無ければ undefined (いつもの一文)。
 */
export function blockedSpotHint(mapId: string, x: number, y: number): string | undefined {
  const m = interiors.get(mapId);
  if (!m?.casino || interiorWalkableAt(m, x, y)) return undefined;
  for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]] as const) {
    const spot = casinoSpotAt(mapId, x + dx, y + dy);
    if (spot) return spot.kind === 'game' ? '台の前に立つと遊べるよ。' : 'カウンターの前に立つと話せるよ。';
  }
  return undefined;
}

/** そのマスにある施設の名前 (エディタの警告文にそのまま使う)。 */
export type FacilityName = '宿屋' | '温泉' | 'なんでも屋' | 'ほこら' | 'カジノ' | 'ゲート';

/**
 * **そのマスの施設** (宿屋 / なんでも屋 / ゲート)。無ければ undefined。
 *
 * 移動判定は NPC を施設より先に見る (ぶつかる = 話す) ので、施設のマスに NPC を
 * 置くとその施設は二度と使えない。NPC エディタが置き場所を避ける判定をここ 1 か所に持つ
 * (フィールドのゲートも同じ理由で塞がる)。
 */
export function facilityAt(mapId: string, x: number, y: number): FacilityName | undefined {
  const inn = innAt(mapId, x, y);
  if (inn) return innFacility(inn);
  if (interiorShopAt(mapId, x, y)) return 'なんでも屋';
  if (shrineAt(mapId, x, y)) return 'ほこら';
  if (casinoSpotAt(mapId, x, y)) return 'カジノ';
  if (gateAt(mapId, x, y)) return 'ゲート';
  return undefined;
}

/** そのマップが内部か (mapId が未知なら false = フィールド扱いに倒す)。 */
export function isInterior(mapId: string | undefined): boolean {
  return !!mapId && mapId !== WORLD_MAP_ID && interiors.has(mapId);
}

/** 外側の絵に選べるパーツか (D-CASTLE-002)。保存の検証と管理画面の選択肢が共有する。 */
export function isInteriorOutsidePart(map: Pick<InteriorMap, 'parts'>, index: number): boolean {
  const part = Number.isInteger(index) ? (map.parts ?? worldParts())[index] : undefined;
  return !!part && !(part.walkable ?? isWalkable(part.terrain as Terrain));
}

/** 内部マップのパーツ index。範囲外は外側の絵の指定 (`outside`)、無ければ undefined。 */
export function interiorPartAt(map: InteriorMap, x: number, y: number): number | undefined {
  if (x < 0 || y < 0 || x >= map.size || y >= map.size) return map.outside;
  return map.tiles[y * map.size + x];
}

/** 内部マップの地形 (パーツ表 → BASE_PALETTE の順に引く)。 */
export function interiorTerrainAt(map: InteriorMap, x: number, y: number): Terrain {
  const idx = interiorPartAt(map, x, y);
  if (idx === undefined) return 'mountain'; // 範囲外は壁扱い (歩けない地形)
  const outside = x < 0 || y < 0 || x >= map.size || y >= map.size;
  // 範囲内は、共通パーツの増設ぶん (8 番以降) を今までどおり平地として扱う。外側だけフィールドの表も引く。
  const part = (map.parts ?? (outside ? worldParts() : undefined))?.[idx];
  return (part?.terrain ?? BASE_PALETTE[idx] ?? 'plains') as Terrain;
}

/**
 * 内部マップの通行判定。**範囲外は歩けない** — 内部マップは端で折り返さない
 * (フィールドの wrap と違い、外に出るのはゲートからだけ)。
 */
export function interiorWalkableAt(map: InteriorMap, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= map.size || y >= map.size) return false;
  // NPC はここでは見ない (walkableIn が見る)。この関数は宿屋・店・ゲート入口の
  // 「歩けるマスか」の検証にも使うので、NPC が立っているだけで保存を弾かない。
  const idx = interiorPartAt(map, x, y);
  if (idx !== undefined) {
    // パーツ自身の通行値が最優先 (フィールドと同じ規則)。内部固有のパーツ表があれば
    // それを、無ければフィールドのパーツ表を見る。
    const own = map.parts?.[idx]?.walkable;
    if (own !== undefined) return own;
    if (!map.parts) {
      const w = worldPartWalkable(idx);
      if (w !== undefined) return w;
    }
  }
  return isWalkable(interiorTerrainAt(map, x, y));
}

/**
 * マップをまたいで通行判定する。`mapId` が内部でなければフィールドの判定に委ねる。
 *
 * **NPC の立っているマスは内部でも塞ぐ** (#613)。フィールドは `isWalkableAt` が
 * 同じ `npcAt` を見るので、移動判定はどのマップでもここ 1 本を通せばよい
 * (web と edge の両方がこれを使う。片方だけだと画面では人がいるのにサーバーは
 * 素通りさせる、という食い違いになる)。
 */
export function walkableIn(mapId: string, x: number, y: number, worldWalkable: (x: number, y: number) => boolean): boolean {
  const m = interiorById(mapId);
  if (!m) return worldWalkable(x, y);
  if (npcAt(m.id, x, y)) return false;
  return interiorWalkableAt(m, x, y);
}
