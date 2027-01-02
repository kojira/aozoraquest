/**
 * **NPC** (#425)。マップに置ける「話しかけられる人」。
 *
 * DQ の作法: NPC はタイルを 1 つ占め、**歩いてぶつかると会話が始まる** (移動はしない)。
 * 通り抜けられると「人」に見えないので、移動判定でも塞ぐ — **web と edge の両方**が
 * この一覧を見る (移動はサーバーが権威。片方だけだと、画面では人がいるのに
 * サーバーは素通りさせる、という食い違いになる)。
 *
 * 保存先は管理者 PDS の `world.npcs` (マップ #421 / モンスター #419 と同じ流儀)。
 * 絵はドット絵 (`npc:<id>` キー) で、無ければ代替の見た目に倒す。
 */

import { assertItemRequirements, isFlagName, itemsSatisfied, type ItemRequirement } from './scenario.js';
import { ITEMS } from './battle.js';
import { NPC_SPRITE_PRESET_IDS, type NpcSpritePresetId } from './npc-sprite-presets.js';
import { WORLD_MAP_ID } from './map-id.js';
import { assertNpcImage, type NpcImage } from './npc-image.js';
import { MAX_STORY_EFFECTS, type StoryEffect } from './story-effect.js';
import { characterTokenIssue } from './character-data.js';

export class NpcDataError extends Error {}

export interface NpcDef {
  id: string;
  /** 名前 (会話の話者として出る)。 */
  name: string;
  /** Explicit bundled appearance; absent preserves the individually drawn sprite. */
  spritePreset?: NpcSpritePresetId;
  /** Explicit uploaded map sprite, independent from the optional dialogue portrait. */
  spriteImage?: NpcImage;
  portraitImage?: NpcImage;
  /**
   * 表情別の会話イラスト (D-DIALOGUE-005)。キーは台詞先頭の表情タグ名 (`[sad]` なら `sad`)。
   * portraitImage と同じ規格。タグの画像が無い行は portraitImage を使う。
   */
  expressionImages?: Record<string, NpcImage>;
  /**
   * **立っているマップ** (#613)。内部マップ (#424) の id、**省略 = フィールド**
   * (`WORLD_MAP_ID`)。mapId の無い旧レコードは無移行でフィールドの NPC として読める。
   */
  mapId?: string;
  /**
   * **ギルドの受付** (Refs #718)。true なら World ではスプライトでなく建物入口として描き、
   * 扉の前から受付会話を開く。立っているマスが扉 (door) の時だけ有効 (保存済みの地形が揃うまで従来の NPC)。
   */
  guildReception?: true;
  /** 立ち位置 (そのマップの座標。フィールドはトーラスで丸める)。 */
  x: number;
  y: number;
  /** セリフ (1 要素 = 1 窓)。ぶつかるたびに先頭から流す。 */
  lines: string[];
  /**
   * **進行フラグで変わるセリフ** (#545)。上から順に見て、条件を満たす最初のものを話す。
   * どれも満たさなければ `lines` (既定のセリフ)。
   *
   * 「橋を直したら村人の話が変わる」を、NPC を作り直さずに書けるようにする。
   */
  /**
   * **立ち去ったあと** (D-HOMURA-SHOW-001)。どれかが立っていたら、地図には本人でなく跡 (すす) を描く。
   * マスは塞いだまま・話すと跡の地の文 (altLines で書く)。見えない壁を作らないため、消さずに跡にする。
   */
  hideFlags?: string[];
  /**
   * 立ち去ったあとの見た目 (D-CASTLE-001)。省略 = 黒い跡、`'none'` = 地図に何も描かない。
   * どちらもマスは塞いだまま、話すと altLines が出る。hideFlags があるときだけ書ける。
   */
  hideMark?: 'none';
  altLines?: Array<{
    /** すべて立っていること。 */
    flags?: string[];
    /** どれも立っていないこと。 */
    notFlags?: string[];
    /** 持っていること (#426)。フラグの代わりに「これを持っていたら別の話をする」。 */
    items?: ItemRequirement[];
    lines: string[];
    /** 読み終えたら始まる戦闘 (world.story の battles の id。D-STORY-009)。 */
    battle?: string;
  }>;
}

export interface NpcsRecord {
  npcs: NpcDef[];
  updatedAt: string;
}

/** 1 セリフの最大長 (DQ の窓に収まる範囲)。 */
export const MAX_NPC_LINE = 120;
/** NPC の総数の上限 (レコードサイズの現実的な範囲)。 */
export const MAX_NPCS = 500;

/** 表情名 (タグの中身)。一覧は持たない — 登録された画像が無ければ通常の絵になるだけ。 */
export const NPC_EXPRESSION_NAME = /^[a-z]+$/;
const LEADING_TAG = /^\[(fx:[a-z-]+|[a-z]+)\]/;

/**
 * 台詞の演出タグ `[fx:name]` (E2)。お知らせと同じ StoryEffect に 1 対 1 で対応する。
 * 一覧にない名前・先頭以外の `[fx:` は検証で弾く (typo のまま保存させない)。
 */
export const NPC_LINE_EFFECT_TAGS: Readonly<Record<string, StoryEffect>> = {
  'fade-black': { kind: 'fade', to: 'black' },
  'fade-clear': { kind: 'fade', to: 'clear' },
  'silhouette-on': { kind: 'silhouette', show: true },
  'silhouette-off': { kind: 'silhouette', show: false },
  'flash-white': { kind: 'flash', color: 'white' },
  'flash-red': { kind: 'flash', color: 'red' },
  'tint-red': { kind: 'tint', color: 'red' },
};

/**
 * 台詞先頭のタグを外す。表情タグ `[name]` は 1 つだけ (D-DIALOGUE-005)、演出タグ `[fx:name]` は
 * 何個でも (E2)。順不同。タグは表示しないが保存データには残す。先頭以外・大文字・数字入りはタグとみなさない。
 */
export function parseNpcLine(raw: string): { expression?: string; effects?: StoryEffect[]; text: string } {
  let text = raw;
  let expression: string | undefined;
  const effects: StoryEffect[] = [];
  for (let m = LEADING_TAG.exec(text); m; m = LEADING_TAG.exec(text)) {
    const tag = m[1] ?? '';
    if (tag.startsWith('fx:')) {
      const effect = Object.hasOwn(NPC_LINE_EFFECT_TAGS, tag.slice(3)) ? NPC_LINE_EFFECT_TAGS[tag.slice(3)] : undefined;
      if (!effect) break;
      effects.push({ ...effect });
    } else if (expression === undefined) expression = tag;
    else break;
    text = text.slice(m[0].length);
  }
  return { ...(expression !== undefined ? { expression } : {}), ...(effects.length ? { effects } : {}), text };
}

/**
 * **地の文の行** (D-HOMURA-SHOW-001)。タグを外した本文が全体で 1 つの全角かっこ「（…）」なら、
 * 話者の名前・絵・声を付けない (状況の説明を NPC の発言にしない)。「（小さな声で）……ようこそ」は発言のまま。
 */
export function isNarrationLine(raw: string): boolean {
  return /^（[^（）]*）$/.test(parseNpcLine(raw).text.trim());
}

/** 立ち去ったあとか (hideFlags のどれかが立っている)。 */
export function npcGone(npc: Pick<NpcDef, 'hideFlags'>, flags: readonly string[]): boolean {
  return (npc.hideFlags ?? []).some((f) => flags.includes(f));
}

/** 台詞が保存できるか (空・長すぎ・演出タグの不正)。理由の文、問題なければ null。 */
function npcLineIssue(l: unknown): string | null {
  if (typeof l !== 'string') return 'セリフが文字列でない';
  const { effects, text } = parseNpcLine(l);
  if (text.includes('[fx:')) return `演出タグが不正 (使えるのは先頭の ${Object.keys(NPC_LINE_EFFECT_TAGS).map((t) => `[fx:${t}]`).join(' ')})`;
  if ((effects?.length ?? 0) > MAX_STORY_EFFECTS) return `演出タグが多すぎる (${MAX_STORY_EFFECTS} 個まで)`;
  const token = characterTokenIssue(text);
  if (token) return token;
  if (text.trim() === '' || l.length > MAX_NPC_LINE) return `空 or ${MAX_NPC_LINE} 文字超`;
  return null;
}

/** その表情の登録画像 (無ければ undefined = 呼出側で通常の portraitImage)。 */
export function npcExpressionImage(npc: Pick<NpcDef, 'expressionImages'>, expression: string | undefined): NpcImage | undefined {
  const images = npc.expressionImages;
  return expression && images && Object.hasOwn(images, expression) ? images[expression] : undefined;
}

let npcList: NpcDef[] = [];
let byKey = new Map<string, NpcDef>();

const WORLD = 1024;
const wrapW = (v: number) => ((v % WORLD) + WORLD) % WORLD;
/** その NPC のマップ (省略 = フィールド)。 */
const mapOf = (n: Pick<NpcDef, 'mapId'>): string => n.mapId ?? WORLD_MAP_ID;
/**
 * マスのキー。フィールドはトーラスで丸め、内部マップは折り返さない (#424 と同じ規則。
 * 内部で丸めると、範囲外の座標が別のマスに化けて見つからない NPC になる)。
 */
const key = (mapId: string, x: number, y: number) =>
  mapId === WORLD_MAP_ID ? `${WORLD_MAP_ID}:${wrapW(x)},${wrapW(y)}` : `${mapId}:${x},${y}`;

/**
 * NPC 一覧を差し替える。`null` / 空で全解除。
 * **壊れた 1 人で全体を落とす** (部分適用しない。他エディタと同じ流儀)。
 */
export function validateNpcs(list: readonly NpcDef[] | null): void {
  const next = list ?? [];
  if (next.length > MAX_NPCS) throw new NpcDataError(`NPC が多すぎる (${next.length} > ${MAX_NPCS})`);
  const ids = new Set<string>();
  const spots = new Set<string>();
  for (const n of next) {
    const where = n?.id ?? '(id なし)';
    if (!n || typeof n.id !== 'string' || n.id.trim() === '') throw new NpcDataError('NPC の id が空');
    if (ids.has(n.id)) throw new NpcDataError(`NPC の id が重複 (${n.id})`);
    ids.add(n.id);
    if (typeof n.name !== 'string' || n.name.trim() === '') throw new NpcDataError(`${where}: 名前が空`);
    const nameIssue = characterTokenIssue(n.name);
    if (nameIssue) throw new NpcDataError(`${where}: 名前の${nameIssue}`);
    if (!Number.isInteger(n.x) || !Number.isInteger(n.y)) throw new NpcDataError(`${where}: 座標が整数でない`);
    // マップの実在・範囲はここでは見ない — NPC は内部マップより先に読み込まれる
    // (読み込み順に依存する検証は、順序が変わった日に全 NPC を落とす)。エディタが見る。
    if (n.mapId !== undefined && (typeof n.mapId !== 'string' || n.mapId.trim() === '')) {
      throw new NpcDataError(`${where}: マップ id が不正`);
    }
    if (n.guildReception !== undefined && n.guildReception !== true) throw new NpcDataError(`${where}: ギルドの受付の指定が不正`);
    if (n.spritePreset !== undefined && !(NPC_SPRITE_PRESET_IDS as readonly unknown[]).includes(n.spritePreset)) {
      throw new NpcDataError(`${where}: 標準の絵が不正 (${n.spritePreset})`);
    }
    if (n.spriteImage !== undefined) assertNpcImage(n.spriteImage, 'sprite');
    if (n.portraitImage !== undefined) assertNpcImage(n.portraitImage, 'portrait');
    if (n.expressionImages !== undefined) {
      if (!n.expressionImages || typeof n.expressionImages !== 'object' || Array.isArray(n.expressionImages)) throw new NpcDataError(`${where}: 表情画像が不正`);
      for (const [tag, image] of Object.entries(n.expressionImages)) {
        if (!NPC_EXPRESSION_NAME.test(tag)) throw new NpcDataError(`${where}: 表情名が不正 (${tag})`);
        assertNpcImage(image, 'portrait');
      }
    }
    const k = key(mapOf(n), n.x, n.y);
    // **同じマスに 2 人は立てない。** ぶつかったときどちらと話すのか決められない。
    if (spots.has(k)) throw new NpcDataError(`${where}: 同じマスに別の NPC がいる (${n.x}, ${n.y})`);
    spots.add(k);
    if (!Array.isArray(n.lines) || n.lines.length === 0) throw new NpcDataError(`${where}: セリフが無い`);
    for (const l of n.lines) {
      const issue = npcLineIssue(l);
      if (issue) throw new NpcDataError(`${where}: セリフが不正 (${issue})`);
    }
    if (n.hideFlags !== undefined && (!Array.isArray(n.hideFlags) || n.hideFlags.length === 0 || !n.hideFlags.every(isFlagName))) {
      throw new NpcDataError(`${where}: 立ち去るフラグが不正`);
    }
    if (n.hideMark !== undefined && n.hideMark !== 'none') throw new NpcDataError(`${where}: 立ち去ったあとの見た目が不正 (${String(n.hideMark)})`);
    if (n.hideMark !== undefined && n.hideFlags === undefined) throw new NpcDataError(`${where}: 立ち去ったあとの見た目があるのに、立ち去るフラグが無い`);
    for (const alt of n.altLines ?? []) {
      if (!alt || !Array.isArray(alt.lines) || alt.lines.length === 0) throw new NpcDataError(`${where}: フラグ別セリフが空`);
      for (const l of alt.lines) {
        const issue = npcLineIssue(l);
        if (issue) throw new NpcDataError(`${where}: フラグ別セリフが不正 (${issue})`);
      }
      assertItemRequirements(alt.items, where, (id) => !!ITEMS[id]);
      // 戦闘の実在は story の検証が見る (story は NPC より後に読み込まれる)。
      if (alt.battle !== undefined && (typeof alt.battle !== 'string' || alt.battle.trim() === '')) throw new NpcDataError(`${where}: 会話の後の戦闘 id が不正`);
      // 条件の無い分岐は既定のセリフと同じなので、書き間違い (フラグ名の打ち漏らし) を疑う。
      if ((alt.flags?.length ?? 0) === 0 && (alt.notFlags?.length ?? 0) === 0 && (alt.items?.length ?? 0) === 0) {
        throw new NpcDataError(`${where}: フラグ別セリフに条件が無い`);
      }
      // シナリオ側と同じ書式で弾く (#545)。typo したフラグの分岐は永久に選ばれない。
      for (const f of [...(alt.flags ?? []), ...(alt.notFlags ?? [])]) {
        if (!isFlagName(f)) throw new NpcDataError(`${where}: フラグ名が不正 (${f})`);
      }
    }
  }
}

export function setNpcs(list: readonly NpcDef[] | null): void {
  validateNpcs(list);
  const next = list ?? [];
  npcList = next.map((n) => ({ ...n, lines: [...n.lines], ...(n.hideFlags ? { hideFlags: [...n.hideFlags] } : {}), ...(n.altLines ? { altLines: n.altLines.map((a) => ({ ...a, lines: [...a.lines], ...(a.items ? { items: a.items.map((r) => ({ ...r })) } : {}) })) } : {}) }));
  byKey = new Map(npcList.map((n) => [key(mapOf(n), n.x, n.y), n]));
}

/** そのマップ・そのマスの NPC (居なければ undefined)。移動判定と会話の両方が使う。 */
export function npcAt(mapId: string, x: number, y: number): NpcDef | undefined {
  return byKey.get(key(mapId, x, y));
}

/** 全 NPC (エディタ用)。 */
export function allNpcs(): readonly NpcDef[] {
  return npcList;
}

/** そのマップに立っている NPC (描画用)。フィールドは `WORLD_MAP_ID`。 */
export function npcsOn(mapId: string): readonly NpcDef[] {
  return npcList.filter((n) => mapOf(n) === mapId);
}

/**
 * その NPC が今話すセリフ (#545)。フラグ別の分岐を上から見て、
 * 最初に条件を満たしたものを返す。満たすものが無ければ既定のセリフ。
 */
export function npcLinesFor(npc: NpcDef, flags: readonly string[], materials: Readonly<Record<string, number>> = {}): string[] {
  return npcAltLineFor(npc, flags, materials)?.lines ?? npc.lines;
}

/** いま選ばれるフラグ別セリフ (無ければ undefined = 既定のセリフ)。会話の後の戦闘 (battle) を引くのに使う。 */
export function npcAltLineFor(npc: NpcDef, flags: readonly string[], materials: Readonly<Record<string, number>> = {}): NonNullable<NpcDef['altLines']>[number] | undefined {
  for (const alt of npc.altLines ?? []) {
    if (alt.flags?.some((f) => !flags.includes(f))) continue;
    if (alt.notFlags?.some((f) => flags.includes(f))) continue;
    if (!itemsSatisfied(alt.items, materials)) continue;
    return alt;
  }
  return undefined;
}

/** NPC の絵のキー (ドット絵の登録簿に相乗り)。 */
export function npcArtKey(id: string): string {
  return `npc:${id}`;
}
