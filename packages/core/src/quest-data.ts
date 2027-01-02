/**
 * **ゲーム内クエスト** (#423)。NPC が発注し、達成すると報酬が出る。
 *
 * デイリークエスト (投稿系) や依頼クエスト (ユーザー間) とは別物で、
 * **ワールド内で完結する** DQ 風のおつかい。定義はエディタで作り、管理者 PDS の
 * `world.quests` に置く (モンスター #419 と同じ流儀)。
 *
 * ## 進行と報酬はサーバーが権威
 *
 * 進行 (討伐数) は `GameState.activeQuests` に、達成済みは `GameState.questsDone` に持ち、
 * **報酬 (パワー・アイテム) は edge が検証して付与する**。client の自己申告では
 * 1 パワーも増えない (docs/21 のサーバー権威)。
 *
 * 達成条件は**サーバーが検証できるものだけ**にする:
 * - defeat: 対象モンスターの討伐数 (勝利時に edge が数える)
 * - collect: 素材の所持数 (権威在庫を見る。達成時に**引き取る**)
 * - talk: 相手の NPC の隣で話しかける (署名済みの位置トークンで edge が確かめる。D-STORY-009)
 * 「場所に行く」は検証手段が固まってから足す。
 */
import { MONSTERS_BY_ID, ITEMS, isFleer } from './battle.js';
import { allNpcs } from './npc-data.js';
import { assertItemRequirements, isFlagName, itemsSatisfied, type ItemRequirement } from './scenario.js';
import { characterTokenIssue } from './character-data.js';

export class QuestDataError extends Error {}

export type QuestObjective =
  | { kind: 'defeat'; monsterId: string; count: number }
  | { kind: 'collect'; itemId: string; count: number }
  /** 相手の NPC に話しかけると、いつものセリフの代わりに `line` が出て達成する。 */
  | { kind: 'talk'; npcId: string; line: string };

export interface GameQuestDef {
  id: string;
  /** 一覧・通知に出す名前。 */
  title: string;
  /** 発注する NPC。ぶつかると依頼を話す。 */
  npcId: string;
  /** 依頼のセリフ (受ける前)。読み終えて選択肢に同意すると受注する。 */
  intro: string[];
  /** 達成時のセリフ (お礼)。 */
  done: string[];
  /** 進行中に話しかけたときのセリフ (省略時は「たのんだよ」風の既定)。 */
  progress?: string[];
  objective: QuestObjective;
  /** 報酬。省略可 (お礼のセリフだけのクエストも作れる)。
   *  equipment = 装備 1 品 (本編の節目の貴重な装備)。choices = 主人公・仲間に合う品から 1 つ選ぶ (2〜6 品。quest-reward.ts)。D-RARE-GEAR-001 */
  reward?: { power?: number; itemId?: string; count?: number; equipment?: string; choices?: string[] };
  /** **解禁フラグ** (#545)。すべて立つまでこのクエストは受注できない (NPC も依頼を話さない)。 */
  requireFlags?: string[];
  /** どれかが立ったら もう受けられない (話が進んだあとに古い依頼を出さない。D-BOSSITEM-001)。受注中のものは続けられる。 */
  notFlags?: string[];
  /** **解禁に要る持ち物** (#426)。フラグの代わりに「これを持っていたら受けられる」を書ける。 */
  requireItems?: ItemRequirement[];
  /** 受注した直後に始まる戦闘 (world.story の battles の id。D-STORY-009)。 */
  startBattle?: string;
  /** **個人の頼みごと** (受付の人自身の話)。ギルドの「依頼を見る」には出さず、受付の「話す」の続きで頼む。報告は「報告する」で受ける。 */
  personal?: true;
}

export interface GameQuestsRecord {
  quests: GameQuestDef[];
  updatedAt: string;
}

/** ギルドの依頼 (各ギルド 2〜6 件。D-RANK-001) を足しても収まる数。 */
export const MAX_GAME_QUESTS = 400;
export const MAX_QUEST_LINE = 120;
/** 選べる品の数 (D-RARE-GEAR-001)。 */
export const MIN_REWARD_CHOICES = 2;
export const MAX_REWARD_CHOICES = 6;
/** 報酬パワーの上限 (打ち間違いで経済を壊さない)。 */
export const MAX_QUEST_REWARD_POWER = 500;

let quests: GameQuestDef[] = [];
let byId = new Map<string, GameQuestDef>();
let byNpc = new Map<string, GameQuestDef[]>();

/**
 * 検証して差し替える。`null` で全解除。**壊れた 1 件で全体を落とす**。
 *
 * npcId / monsterId / itemId の実在は**読み込み順に依存する** — NPC・モンスター・
 * アイテムのレコードを先に適用してから呼ぶこと (world-authoring がその順で読む)。
 */
export function validateGameQuests(list: readonly GameQuestDef[] | null): void {
  const next = list ?? [];
  if (next.length > MAX_GAME_QUESTS) throw new QuestDataError(`クエストが多すぎる (${next.length} > ${MAX_GAME_QUESTS})`);
  const ids = new Set<string>();
  const npcIds = new Set(allNpcs().map((n) => n.id));
  for (const q of next) {
    const where = q?.id ?? '(id なし)';
    if (!q || typeof q.id !== 'string' || q.id.trim() === '') throw new QuestDataError('クエストの id が空');
    if (ids.has(q.id)) throw new QuestDataError(`id が重複 (${q.id})`);
    ids.add(q.id);
    if (typeof q.title !== 'string' || q.title.trim() === '') throw new QuestDataError(`${where}: タイトルが空`);
    if (!npcIds.has(q.npcId)) throw new QuestDataError(`${where}: NPC が存在しない (${q.npcId})`);
    for (const [name, lines] of [['intro', q.intro], ['done', q.done], ['progress', q.progress ?? ['たのんだよ。']]] as const) {
      if (!Array.isArray(lines) || lines.length === 0) throw new QuestDataError(`${where}: ${name} が空`);
      for (const l of lines) {
        if (typeof l !== 'string' || l.trim() === '' || l.length > MAX_QUEST_LINE) {
          throw new QuestDataError(`${where}: ${name} のセリフが不正`);
        }
      }
    }
    // 人物の名前 {c:id} (D-CHAR-001) は形だけ見る。id の有無は保存のとき。
    for (const t of [q.title, ...q.intro, ...q.done, ...(q.progress ?? []), ...(q.objective?.kind === 'talk' ? [q.objective.line] : [])]) {
      const issue = typeof t === 'string' ? characterTokenIssue(t) : null;
      if (issue) throw new QuestDataError(`${where}: ${issue}`);
    }
    const o = q.objective;
    if (!o) throw new QuestDataError(`${where}: 達成条件が無い`);
    if (o.kind === 'defeat') {
      const target = MONSTERS_BY_ID[o.monsterId];
      if (!target) throw new QuestDataError(`${where}: モンスターが存在しない (${o.monsterId})`);
      // 逃げる敵は依頼で出やすくならず、出ても逃げる。討伐依頼の的にしない (D-BALANCE-003)。
      if (isFleer(target)) throw new QuestDataError(`${where}: 逃げる敵 (${o.monsterId}) は討伐依頼の的にできない`);
    } else if (o.kind === 'collect') {
      if (!ITEMS[o.itemId]) throw new QuestDataError(`${where}: アイテムが存在しない (${o.itemId})`);
    } else if (o.kind === 'talk') {
      if (!npcIds.has(o.npcId)) throw new QuestDataError(`${where}: 話す相手の NPC が存在しない (${o.npcId})`);
      if (typeof o.line !== 'string' || o.line.trim() === '' || o.line.length > MAX_QUEST_LINE) throw new QuestDataError(`${where}: 話す相手のセリフが不正`);
    } else {
      throw new QuestDataError(`${where}: 達成条件の種類が不正`);
    }
    if (o.kind !== 'talk' && (!Number.isInteger(o.count) || o.count < 1 || o.count > 99)) throw new QuestDataError(`${where}: 個数は 1〜99`);
    if (q.requireFlags !== undefined) {
      if (!Array.isArray(q.requireFlags)) throw new QuestDataError(`${where}: requireFlags が配列でない`);
      for (const f of q.requireFlags) {
        // シナリオ側と同じ書式で弾く (#545)。大文字などの typo を通すと、
        // そのフラグは永久に立たず**誰も受注できないクエスト**が無言で生まれる。
        if (!isFlagName(f)) throw new QuestDataError(`${where}: 解禁フラグ名が不正 (${f})`);
      }
    }
    if (q.notFlags !== undefined && (!Array.isArray(q.notFlags) || !q.notFlags.every(isFlagName))) throw new QuestDataError(`${where}: notFlags のフラグ名が不正`);
    assertItemRequirements(q.requireItems, where, (id) => !!ITEMS[id]);
    // 戦闘の実在は story の検証が見る (story はクエストより後に読み込まれる)。
    if (q.startBattle !== undefined && (typeof q.startBattle !== 'string' || q.startBattle.trim() === '')) throw new QuestDataError(`${where}: 受注後の戦闘 id が不正`);
    if (q.personal !== undefined && typeof q.personal !== 'boolean') throw new QuestDataError(`${where}: personal が真偽値でない`);
    if (q.reward) {
      if (q.reward.power !== undefined && !(Number.isInteger(q.reward.power) && q.reward.power > 0 && q.reward.power <= MAX_QUEST_REWARD_POWER)) {
        throw new QuestDataError(`${where}: 報酬パワーは 1〜${MAX_QUEST_REWARD_POWER}`);
      }
      if (q.reward.itemId !== undefined) {
        if (!ITEMS[q.reward.itemId]) throw new QuestDataError(`${where}: 報酬アイテムが存在しない (${q.reward.itemId})`);
        if (!(Number.isInteger(q.reward.count) && (q.reward.count ?? 0) > 0)) throw new QuestDataError(`${where}: 報酬アイテムの個数が不正`);
      }
      // 装備の実在・カジノの景品でないこと・16 職が選べることは保存の検査 (preciousIssue)。装備は どうぐ のレコードにあるので形だけ見る。
      if (q.reward.equipment !== undefined && (typeof q.reward.equipment !== 'string' || q.reward.equipment.trim() === '')) throw new QuestDataError(`${where}: 報酬の装備 id が不正`);
      const ch = q.reward.choices;
      if (ch !== undefined) {
        if (!Array.isArray(ch) || ch.length < MIN_REWARD_CHOICES || ch.length > MAX_REWARD_CHOICES || ch.some((id) => typeof id !== 'string' || id.trim() === '')) throw new QuestDataError(`${where}: 選べる品は ${MIN_REWARD_CHOICES}〜${MAX_REWARD_CHOICES} 品の装備 id`);
        if (new Set(ch).size !== ch.length) throw new QuestDataError(`${where}: 選べる品が重複している`);
        if (q.reward.equipment !== undefined) throw new QuestDataError(`${where}: 報酬の装備と選べる品は同時に付けられない`);
      }
    }
  }
}

/** まだ受けていないクエストを受けられるか (解禁フラグ・notFlags・持ち物)。出す側 (web) と受ける側 (edge) が同じものを見る。 */
export function questUnlocked(q: GameQuestDef, flags: readonly string[], materials: Readonly<Record<string, number>>): boolean {
  return (q.requireFlags ?? []).every((f) => flags.includes(f)) && !(q.notFlags ?? []).some((f) => flags.includes(f)) && itemsSatisfied(q.requireItems, materials);
}

export function setGameQuests(list: readonly GameQuestDef[] | null): void {
  validateGameQuests(list);
  const next = list ?? [];
  quests = next.map((q) => ({ ...q, intro: [...q.intro], done: [...q.done], ...(q.progress ? { progress: [...q.progress] } : {}), ...(q.requireFlags ? { requireFlags: [...q.requireFlags] } : {}), ...(q.notFlags ? { notFlags: [...q.notFlags] } : {}), ...(q.requireItems ? { requireItems: q.requireItems.map((r) => ({ ...r })) } : {}), ...(q.reward ? { reward: { ...q.reward, ...(q.reward.choices ? { choices: [...q.reward.choices] } : {}) } } : {}) }));
  byId = new Map(quests.map((q) => [q.id, q]));
  byNpc = new Map();
  for (const q of quests) byNpc.set(q.npcId, [...(byNpc.get(q.npcId) ?? []), q]);
}

export function gameQuests(): readonly GameQuestDef[] {
  return quests;
}

export function gameQuestById(id: string): GameQuestDef | undefined {
  return byId.get(id);
}

/** その NPC の依頼を定義順に返す。 */
export function gameQuestsByNpc(npcId: string): readonly GameQuestDef[] {
  return byNpc.get(npcId) ?? [];
}

/** 達成条件の文 (「そらいろスライムを 3 たい」「やくそうを 2 こ」「かじやと はなす」)。 */
export function questObjectiveText(def: GameQuestDef): string {
  const o = def.objective;
  if (o.kind === 'talk') return `${allNpcs().find((n) => n.id === o.npcId)?.name ?? o.npcId}と話す`;
  return o.kind === 'defeat'
    ? `${MONSTERS_BY_ID[o.monsterId]?.name ?? o.monsterId}を${o.count}体`
    : `${ITEMS[o.itemId]?.name ?? o.itemId}を${o.count}こ`;
}

/**
 * 進捗 1 行 (「そらいろスライムを 3 たい (2/3)」)。画面に出す文はここ 1 か所で組む。
 * defeat の進み具合は `GameState.activeQuests[].progress` (勝利時に edge が数える)、
 * collect は**所持数**が進捗 (達成時に引き取られるので、別に数えない)。
 */
export function questProgressLine(def: GameQuestDef, progress: number, materials: Record<string, number>): string {
  const o = def.objective;
  if (o.kind === 'talk') return questObjectiveText(def);
  const have = o.kind === 'defeat' ? progress : (materials[o.itemId] ?? 0);
  return `${questObjectiveText(def)} (${Math.min(have, o.count)}/${o.count})`;
}
