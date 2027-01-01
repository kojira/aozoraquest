/**
 * バトル状態の型と開始 (startBattle)。
 * (battle.ts から責務ごとに分割。公開 API は battle.ts から再エクスポート)
 */

import { trackFxSides, type TurnFx } from './battle-fx.js';
import { type Archetype, type StatArray } from './types.js';
import { type GearSelection } from './equipment.js';
import { type CombatSides } from './combat-target.js';
import { createRng } from './battle-rng.js';
import { type JobSkill, skillForJob, skillsForJob, mpGainsFor, mpTraitChanceOf } from './battle-job-skills.js';
import type { HeroClass } from './novice.js';
import { type Combatant, playerCombatant } from './battle-combatant.js';
import { type Tier, MONSTERS_BY_ID, summonMonster, monsterCombatant } from './battle-monsters.js';
import { encounterGroupSize, groupable, MAX_GROUP_SIZE } from './battle-group.js';
import { carriedBattleItems } from './battle-items.js';

// ─── バトル状態と解決 ───────────────────────────────────────

/** item = 戦闘用のどうぐ (D-ITEM-001)。どれを使うかは resolveTurn の itemId で渡す。 */
export type Command = 'attack' | 'guard' | 'skill' | 'herb' | 'tonic' | 'flee' | 'item';

export type BattleOutcome = 'ongoing' | 'win' | 'lose' | 'fled' | 'monster-fled';

/** 戦闘に載るストーリー戦の設定 (D-STORY-009)。 */
export interface StoryBattleState {
  canFlee: boolean; scripted?: boolean; lines?: StoryBattleLine[];
  /** この敵を倒したら、続けて同じ戦闘に出る敵の id (残り。D-FINALE-LENGTH-001)。 */
  next?: string[];
}
/** ストーリー戦の地の文: turn ターン目の終わりに text を出す (D-HOMURA-SHOW-001)。 */
export interface StoryBattleLine { turn: number; text: string }

/** そのターンの終わりのストーリーの地の文を events に積む (1 人戦と群れの両方が呼ぶ)。 */
export function pushStoryBattleLines(state: Pick<BattleState, 'story' | 'turn' | 'outcome'>, events: TurnEvent[], names: (t: string) => string): void {
  if (state.outcome !== 'ongoing') return;
  for (const l of state.story?.lines ?? []) if (l.turn === state.turn) events.push({ actor: 'monster', text: names(l.text) });
}

export type TransformStage = 'quiet' | 'rise' | 'change' | 'done';

export interface TurnEvent {
  /** 誰の行動か */
  actor: 'player' | 'monster';
  /** 表示用テキスト (UI はこれを流すだけでよい) */
  text: string;
  /** ダメージ量 (被弾演出用)。回避/防御などで 0 のこともある */
  damage?: number;
  /** 対象が倒れたか */
  fatal?: boolean;
  /** このイベント直後の HP (#764)。UI はダメージの行でこの値に変える。旧 state には無い。
   *  allies は仲間がいるときだけ (味方ごと。[0] が主人公。D-PARTY-001)。 */
  hp?: { player: number; monsters: number[]; allies?: number[] };
  /** この行から敵が次の姿になる (D-FINALE-LENGTH-001)。UI はここまで前の姿を見せる。 */
  nextPhase?: true;
  /** 変身の場面の行 (D-FINALE-FORM-001): quiet 静まる → rise 前ぶれ → change 姿が変わる → done 変わった後。 */
  transform?: TransformStage;
  /** この行の技が、だれに当たったか (D-SKILLFX-001)。画面のエフェクト用。ふつうのこうげきには無い。 */
  fx?: TurnFx;
}

export interface BattleState {
  seed: number;
  turn: number;
  player: Combatant;
  monster: Combatant;
  monsterId: string;
  /** マルチ戦闘の味方陣 (player + 召喚 + NPC)。#453 / docs/25 §14.8。省略時はソロ = [player]。
   *  慣例として allies[0] === player (player 固有資源 herbs/tonics 等は BattleState 側に残す)。 */
  allies?: Combatant[];
  /** マルチ戦闘の敵陣 (モンスター群)。省略時はソロ = [monster]。慣例として enemies[0] === monster。 */
  enemies?: Combatant[];
  /** 署名スキル (Lv1 の基本技)。playerSkills が無い旧 sealed state のフォールバック用。 */
  playerSkill: JobSkill;
  /** その jobLevel で使える全とくぎ ([0]=署名の名前 + 習得済みキット技)。UI は毎ターンここから選ぶ (#436)。 */
  playerSkills: JobSkill[];
  outcome: BattleOutcome;
  /** 残りやくそう (持ち込み分)。使うと減る。 */
  herbs: number;
  /** このバトルで使ったやくそう数 (記録用 → 在庫から差し引く)。 */
  herbsUsed: number;
  /** 残りそらのしずく (MP 回復薬)。 */
  tonics: number;
  /** このバトルで使ったそらのしずく数 (記録用 → 在庫から差し引く)。 */
  tonicsUsed: number;
  /** 持ち込んだ戦闘用のどうぐ (id → 残り数、D-ITEM-001)。旧 sealed state には無い (= 0 個)。 */
  battleItems?: Record<string, number>;
  /** このバトルで使ったどうぐ (id → 数。決着で手持ちから引く)。 */
  battleItemsUsed?: Record<string, number>;
  /** たたかう / ぼうぎょ の MP 回復量 (ジョブ特性 JOB_MP_TRAITS 込み。UI 表示用にも使う) */
  mpAttackGain: number;
  mpGuardGain: number;
  /** MP 特性名 (特性なしジョブは undefined) */
  mpTraitName?: string;
  /** MP 特性の発動確率 (0〜1)。undefined = 毎ターン確実 (従来どおり)。JOB_MP_TRAITS.chance を参照。 */
  mpTraitChance?: number;
  /** 直近ターンのイベント列 (UI 演出用。全履歴は保持しない = 状態を軽く保つ) */
  lastEvents: TurnEvent[];
  /** ストーリー戦 (D-STORY-009)。敵は逃げない。canFlee=false なら「にげる」を受け付けない。
   *  scripted = 台本負け (負けて話が進む。勝敗の決まり方はふつうと同じ。負けても何も失わない: edge)。
   *  lines = そのターンの終わりに出す地の文 (D-HOMURA-SHOW-001)。 */
  story?: StoryBattleState;
  /** ほかの人から受けた回復 (味方の位置ごと。戻った HP ÷ 最大 HP の合計)。決着できずなに足す (D-PARTY-004)。 */
  healReceived?: number[];
  /** 仲間ごとの さくせん／めいれい (allies と同じ並び。[0] の主人公は空。D-PARTY-004)。封印の時点の値。無い＝おまかせ。 */
  allyModes?: Array<AllyMode | undefined>;
  /** allies[1..] の仲間の id (allyModes があるときだけ。画面が めいれい を送る相手を知るため)。 */
  partyIds?: string[];
}

/** 仲間の さくせん (♥2) と めいれい (♥3)。無い＝おまかせ (D-PARTY-004)。 */
export type AllyMode = 'gangan' | 'inochi' | 'jumon' | 'manual';
export const ALLY_MODES: readonly AllyMode[] = ['gangan', 'inochi', 'jumon', 'manual'];

/** めいれい の仲間の 1 手 (主人公と同じ形。にげる は無い)。targetIndex は生きている敵 (味方をねらう手は味方) の何番目か。 */
export interface AllyOrder {
  command: Exclude<Command, 'flee'>;
  skillIndex: number;
  targetIndex: number;
  itemId?: string;
}

/**
 * 戦闘の両陣営を取り出す (#453)。マルチ戦闘なら allies/enemies 配列、ソロ (未設定 or 旧 sealed
 * state) なら [player]/[monster] に退避する。ターゲット解決・行動順の単一窓口。
 */
export function combatSides(state: BattleState): CombatSides {
  return {
    allies: state.allies && state.allies.length > 0 ? state.allies : [state.player],
    enemies: state.enemies && state.enemies.length > 0 ? state.enemies : [state.monster],
  };
}

/**
 * push するたびに、その直後の HP を `hp` に記録するイベント列 (#764)。戦闘処理は combatant を
 * その場で書き換えてから push するので、push 時点の HP = そのイベントの結果。ターンの終わりに
 * `[...events]` で普通の配列へ戻す (push の差し替えを state に残さない)。
 */
export function hpRecordingEvents(sides: () => CombatSides): TurnEvent[] {
  const events: TurnEvent[] = [];
  const push = (...items: TurnEvent[]): number => {
    const { allies, enemies } = sides();
    for (const e of items) {
      const hp = { player: allies[0]!.hp, monsters: enemies.map((m) => m.hp), ...(allies.length > 1 ? { allies: allies.map((a) => a.hp) } : {}) };
      Array.prototype.push.call(events, { ...e, hp });
    }
    return events.length;
  };
  Object.defineProperty(events, 'push', { value: push });
  trackFxSides(events, sides);
  return events;
}

/** バトル開始状態を作る。herbs = 持ち込むやくそう数 (持っている数。上限なし。D-CARRY-001)。 */
export function startBattle(
  archetype: HeroClass,
  jobLevel: number,
  playerLevel: number,
  displayName: string,
  tier: Tier,
  seed: number,
  herbs = 0,
  /** フィールドの現在 HP/MP を引き継いでバトルを始める (あおぞらワールドでは
   *  HP/MP が戦闘をまたいで持続する。docs/19)。未指定は全快で開始 (試練)。 */
  carry?: { hp?: number; mp?: number },
  extras?: {
    /** 持ち込むそらのしずく (MP 回復薬) 数 (持っている数)。 */
    tonics?: number;
    /** プレイヤーの基底ステータス (プロフィールの rpgStats)。未指定はジョブ基準値。 */
    baseStats?: StatArray;
    /** 装備中の装備 id 列 (EQUIPMENT)。sim 用の簡易形 */
    equipIds?: readonly string[];
    /** 装備中の個体 (強化値つき)。アプリ本則 */
    gear?: GearSelection;
    /** 地域の相性 (regionAffinity)。指定するとその型のモンスターが出やすくなる。 */
    affinity?: number;
    /** 受注中の討伐依頼の敵 id (questEncounterFocus)。主敵と群れの追加の敵の抽選で出やすくなる (D-EARLY-001)。 */
    focus?: readonly string[];
    /** 地方の帯 (bandForRegion。D-BALANCE-003・D-T2ENTRY-001)。敵の顔ぶれがこの帯のものになる (群れの数の段は tier1 だけ)。省略・0 は帯なし。 */
    band?: number;
    /** 敵 HP/MP の分散 (±割合)。world 遭遇のみ指定、trial は未指定 = 0 (固定)。 */
    vitalsVariance?: number;
    /** 出現を tier 抽選せず**この id のモンスターに固定**する (模擬戦シミュレータ用)。
     *  未知 id は無視して従来どおり tier 抽選。 */
    monsterId?: string;
    /** 追加の敵数 (#453 マルチ戦闘: 群れ)。0=ソロ (従来・enemies 未設定)、1〜4 で計 2〜5 体 (MAX_GROUP_SIZE)。
     *  各追加敵は同 tier から別 seed で抽選し monsterId を保持。allies=[player]・enemies=[主敵, …追加] を設定。 */
    extraEnemies?: number;
    /** ストーリー戦 (D-STORY-009)。BattleState.story にそのまま載る。 */
    story?: StoryBattleState;
    /** 群れを使う (D-PARTY-001)。tier 抽選の主敵から encounterGroupSize で数を決め、追加の敵も同じ tier から選ぶ
     *  (fleer・レアは入れない)。monsterId 固定や extraEnemies を渡したときは使わない。
     *  partySize = この戦闘に出る人数 (主人公を含む。D-PARTY-005: 人数が多いほど群れが大きい)。 */
    group?: { partySize: number };
    /** 持ち込む戦闘用のどうぐ (id → 数)。持っている数だけ (D-ITEM-001・D-CARRY-001)。 */
    battleItems?: Readonly<Record<string, number>>;
  },
): BattleState {
  const player = playerCombatant(archetype, jobLevel, playerLevel, displayName, extras?.baseStats, extras?.equipIds, extras?.gear);
  if (carry?.hp !== undefined) {
    player.hp = Math.max(1, Math.min(player.maxHp, Math.floor(carry.hp)));
  }
  if (carry?.mp !== undefined) {
    player.mp = Math.max(0, Math.min(player.maxMp, Math.floor(carry.mp)));
  }
  const variance = extras?.vitalsVariance ?? 0;
  const forced = extras?.monsterId ? MONSTERS_BY_ID[extras.monsterId] : undefined;
  const { def, combatant } = forced
    ? { def: forced, combatant: monsterCombatant(forced, variance, createRng((seed ^ 0x2a9f) >>> 0)) }
    : summonMonster(tier, playerLevel, seed, jobLevel, extras?.affinity, variance, undefined, extras?.focus, extras?.band);
  const gains = mpGainsFor(archetype);
  // #453 群れ: 追加の敵を別 seed で抽選 (最大 計 MAX_GROUP_SIZE 体)。0 のとき enemies 未設定 = 従来ソロ。
  // group (D-PARTY-001) は数を seed から決める。fleer・レアは追加の敵に選ばない。
  const grouped = !!extras?.group && !forced && extras.extraEnemies === undefined;
  const extraCount = grouped
    ? encounterGroupSize(tier, seed, def, true, extras.group!.partySize, extras.band) - 1
    : Math.max(0, Math.min(MAX_GROUP_SIZE - 1, Math.floor(extras?.extraEnemies ?? 0)));
  const enemies: Combatant[] = [combatant];
  for (let i = 0; i < extraCount; i++) {
    const es = (seed ^ (0x9e3779b1 * (i + 1))) >>> 0;
    enemies.push(
      forced
        ? monsterCombatant(forced, variance, createRng((es ^ 0x2a9f) >>> 0))
        : summonMonster(tier, playerLevel, es, jobLevel, extras?.affinity, variance, grouped ? groupable : undefined, extras?.focus, extras?.band).combatant,
    );
  }
  return {
    seed,
    turn: 0,
    player,
    monster: combatant,
    monsterId: def.id,
    ...(extraCount > 0 ? { allies: [player], enemies } : {}),
    playerSkill: skillForJob(archetype),
    playerSkills: skillsForJob(archetype, jobLevel),
    outcome: 'ongoing',
    herbs: Math.max(0, Math.floor(herbs)),
    herbsUsed: 0,
    tonics: Math.max(0, Math.floor(extras?.tonics ?? 0)),
    tonicsUsed: 0,
    ...(extras?.battleItems ? { battleItems: carriedBattleItems(extras.battleItems), battleItemsUsed: {} } : {}),
    mpAttackGain: gains.attackGain,
    mpGuardGain: gains.guardGain,
    ...(gains.traitName ? { mpTraitName: gains.traitName } : {}),
    ...(gains.chance !== undefined ? { mpTraitChance: mpTraitChanceOf(gains.chance, player.luk)! } : {}),
    lastEvents: [],
    ...(extras?.story ? { story: { canFlee: extras.story.canFlee, ...(extras.story.scripted ? { scripted: true } : {}), ...(extras.story.lines?.length ? { lines: extras.story.lines.map((l) => ({ ...l })) } : {}), ...(extras.story.next?.length ? { next: [...extras.story.next] } : {}) } } : {}),
  };
}
