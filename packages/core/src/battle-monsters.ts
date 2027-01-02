/**
 * モンスター定義・素材カタログ・tier・XP・召喚。
 * (battle.ts から責務ごとに分割。公開 API は battle.ts から再エクスポート)
 */

import { type StatArray } from './types.js';
import { type Element } from './elements.js';
import { BATTLE_TUNING, monsterTierScaleFor } from './battle-tuning.js';
import { createRng } from './battle-rng.js';
import { type Combatant, makeCombatant, monsterStats } from './battle-combatant.js';
import { withCharacterNames } from './character-data.js';
import type { SkillEffect } from './skills.js';
import type { StatusId } from './statuses.js';

// ─── モンスター ─────────────────────────────────────────────

export type MonsterAbilityId = 'charger' | 'healer' | 'fleer' | 'caster' | 'debuffer' | 'selfDestruct' | 'canceller';
/** 敵が状態を消す技 (D-SUPPORT-002。cancel-statuses.ts)。buffs = 味方みんなの強化を消す (かき消しの いき)、
 *  ailments = 自分の群れの弱体を消す (みぶるい。1 体の戦いでは自分)。能力 'canceller' か、型の手 'cancel' で使う。 */
export interface MonsterCancel { name: string; kind: import('./cancel-statuses.js').MonsterCancelKind }
/** 敵の技の対象。'one' = 味方 1 人 (ランダム)、'all' = 生きている味方全員 (1 人戦では主人公だけ)。 */
export type MonsterMoveTarget = 'one' | 'all';
/** 敵が使う弱体 (味方へ) か、自分への強化 (target 'self')。既存の状態エンジン (applyStatus) で付ける。 */
export interface MonsterDebuff {
  name: string;
  status: StatusId;
  /** 付く確率 (0〜1)。 */
  chance: number;
  turns: number;
  magnitude?: number;
  /** 既定 'one'。'allies' = 自分の群れの敵みんな (battle-group-buff.ts。1 体の戦いでは自分だけ)。 */
  target?: MonsterMoveTarget | 'self' | 'allies';
}

/** 絵のキー。monsterArt レコード (`world.monsterArt`) の id と同じ。対応する絵が無ければ「?」で描く
 *  (D-MONSTER-001 PR2: 種を足すのにコードを直さない)。tint が効くかどうかは絵に差し込み口があるかで決まる。 */
export type MonsterSpecies = string;

export interface DropDef {
  /** 素材 ID (ITEMS のキー) */
  item: string;
  /** 基礎ドロップ率 (0..1)。luk で上振れ。 */
  chance: number;
}

/**
 * エリアの難易度段階 (#536)。**3 段階では雑すぎる**ので 6 段階に広げた。
 *
 * DQ は序盤 4 XP → 中盤 35 → 終盤 12200 と連続的に伸びるのに、3 バケツだと
 * tier1 内 (2〜7 XP) と tier2 内 (34〜52) の間に断絶ができる。tier を増やし、
 * さらに敵ごとの `level` (想定プレイヤーレベル) と組み合わせることで、
 * 「同じエリアの中でも敵ごとに強さが違う」DQ らしい階段になる。
 *
 * **敵が 3 体以上揃った帯までしか遭遇に使わない** (`MAX_POPULATED_TIER`)。現状 tier4 以上は
 * 1〜2 体しかいないので、距離が上限に達しても tier3 止まりになる。敵を足せば自動で伸びる。
 */
export type Tier = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

/** **魔王の城を置く予定のリージョン** (#536)。
 *  左上を (1,1) としたときの (4,4) と (5,4)。
 *
 *  **まだ tier7 として扱っていない。** 地形を実測したところ「山に囲まれた閉領域」では
 *  なく、region#27 は歩行可能 52% / tier1-2 と 109 タイル接し、region#28 は歩行可能 26% で
 *  **街「おおたきの宿」がある** (計測: 4 近傍で歩行可能タイル同士が接する数)。
 *  詳しい経緯と有効化の条件は `tierForRegion` と docs/19 §6.4.7 を参照。 */
export const DEMON_CASTLE_REGIONS: readonly number[] = [27, 28];


export interface MonsterDef {
  id: string;
  name: string;
  species: MonsterSpecies;
  /** 試練の階級。1=手習い 2=修練 3=真剣勝負 */
  tier: Tier;
  /** [atk, def, agi, int, luk] — 合計はおおむね 100 で職と同尺度 */
  stats: StatArray;
  /** HP/MP を明示する (プレイヤーと同じ完全ステータスブロック)。
   *  省略時は従来どおり def/int から導出 (後方互換)。はぐれメタル型のように
   *  「導出だと def なりに HP が出てしまう」敵を低 HP に手調整するのに使う。
   *  値は tier/レベル係数で従来同様にスケールする (基準値のみ明示)。 */
  hp?: number;
  mp?: number;
  /** 出現の重み (default 1)。レア敵 (はぐれメタル等) は 1 未満にして稀にする。 */
  spawnWeight?: number;
  /** 色違い変種の主要な塗り色 (CSS color)。同じ species の SVG の主体色を差し替えて
   *  「あかいスライム」等の強い版/レッサーを安価に作る。
   *  hue-rotate は輝度保存で狙った色にならない事故があるため明示色を持たせる。 */
  tint?: string;
  /** 戦闘での絵の大きさ (1〜3 倍。既定 1)。見た目だけで強さは変わらない (D-FINALE-FORM-001)。 */
  artScale?: number;
  /** 次の姿として出るときの変身の文 (3〜8 行。D-FINALE-FORM-001)。最初が静まる行、最後から 2 つめで姿が変わり、最後が変わった後。無ければ intro の 1 行。 */
  transformLines?: readonly string[];
  /** 勝利時に得る XP の**個別上書き**。省略時は `strengthXp(def)` が戦闘での実際の強さから出す (D-XP-001)。
   *  ストーリーの敵と、低 HP なのに高 XP のはぐれメタル型ジャックポットだけがここを持つ。 */
  xp?: number;
  drops: readonly DropDef[];
  /** **貴重な装備のまれなドロップ** (D-RARE-GEAR-001)。1 体に 1 品。permille = 1000 分のいくつ (整数。PDS に小数を入れない)。
   *  確率は dropChance (運・巫女の直感で上がる。上がり方は rareGearLukLift)。決めるのは gear-drops.ts。 */
  gearDrop?: { equipment: string; permille: number };
  /** ひとこと (召喚時の口上に使う) */
  intro: string;
  /** 強攻撃 (charger の ため攻撃) の技名。charger 以外は省略可。 */
  skillName?: string;
  /** 行動タイプ (戦略性のためのバリエーション)。
   *  未指定 = plain (通常攻撃 + 低 HP でたまに防御)。
   *  'charger' = 1 ターン ため → 強攻撃 (予告を防御する読み合い。全体の ~20%)。
   *  'healer' = 低 HP でたまに自己回復 (削り切る前に倒す読み合い)。
   *  'fleer' = 毎ターン逃走を試みる (はぐれメタル型。倒す前に逃げられると報酬ゼロ)。
   *  'caster' = たまに魔法を撃つ (def 無視の属性魔撃。#456: 対物理型の看板 覇王/不動 の弱点=魔法を
   *    成立させ、後続 (#483) の清き心 (魔法反射) の前提にもなる。要 spell 定義)。 */
  ability?: MonsterAbilityId;
  /**
   * 複数の能力 (#592 段階 2)。**優先順は配列の順** — 毎ターン先頭から聞き、最初に
   * 特別な行動 (attack 以外) を返した能力を採る。全員 attack なら通常攻撃。
   * 「HP が減ったら回復、それ以外はためる」= ['healer', 'charger']。
   * 指定があれば `ability` (単数) より優先。単数は後方互換で残す。
   */
  abilities?: readonly MonsterAbilityId[];
  /** healer の回復技名 (省略時デフォルト)。 */
  healName?: string;
  /** healer の回復幅 (maxHp に対する割合 0〜1)。省略時は BATTLE_TUNING.healerHealRatio。
   *  **healAmount があればそちらが勝つ。** 割合は HP の大きい敵ほど強くなる
   *  (HP100 の敵が毎回 30 戻る) ので、原則は固定値を使う。 */
  healRatio?: number;
  /** healer の回復量 (固定値)。**エディタの既定はこちら** — 割合回復は強すぎる (#419)。 */
  healAmount?: number;
  /**
   * 能力の発動パラメータの上書き (#592 段階 1)。省略時は BATTLE_TUNING の全体既定。
   * 「よくためる敵」「なかなか逃げない敵」を、コードを触らずデータで作れる。
   */
  abilityParams?: {
    /** charger: ため確率 (0〜1)。 */
    chargeChance?: number;
    /** healer: 回復確率 (0〜1)。 */
    healChance?: number;
    /** healer: 発動する HP 閾値 (0〜1。これを下回ったら回復を考える)。 */
    lowHpRatio?: number;
    /** caster: 詠唱確率 (0〜1)。 */
    castChance?: number;
    /** fleer: 逃走の基礎確率 (0〜1。agi 補正の前)。 */
    fleeBase?: number;
    /** debuffer: 弱体・自分の強化を使う確率 (0〜1)。 */
    debuffChance?: number;
    /** canceller: 消せるものがあるとき、消す技を使う確率 (0〜1)。 */
    cancelChance?: number;
  };
  /** caster の魔法 (#456)。def 無視・属性つきの int スケール魔撃。ダメージ = min〜max + int*intScale。
   *  魔法致死は onLethal を通らない (物理耐性の覇王/不動 も魔法では死ぬ = 設計どおりの弱点)。
   *  データ規約: min <= max (span 負を避ける)。caster の攻撃ラベルは skillName でなくこの name を使う。 */
  spell?: { name: string; element?: Element; min: number; max: number; intScale?: number; target?: MonsterMoveTarget };
  /** ため攻撃の対象 (D-PARTY-002 §12a)。'all' は生きている味方全員。既定 'one'。 */
  chargedTarget?: MonsterMoveTarget;
  /** ボスの型 (D-ENDGAME-001)。HP の段ごとに 2〜3 通りの手の列。あれば ability より先に使い、MP は使わない。 */
  patternSets?: readonly import('./battle-boss-pattern.js').PatternSet[];
  /** この だいじなもの を使われると、sealable の手を戦いの最後まで使えなくなる (D-BOSSITEM-001)。
   *  text = 反応の 1 行、fizzle = 前ぶれを出したあとの手が不発になったときの 1 行。 */
  itemReaction?: { itemId: string; text: string; fizzle: string };
  /** drain が止まる、前ぶれのあとに弱点で受けた量。 */
  drainBreak?: number;
  /** debuffer の技 (D-PARTY-002 §12a。最大 2 つ)。先頭から見て、まだ付いていない状態のものを使う。 */
  debuffs?: readonly MonsterDebuff[];
  /** 状態を消す技 (D-SUPPORT-002。1〜2 個)。能力 'canceller' は消せるものがあるとき abilityParams.cancelChance で使う。 */
  cancels?: readonly MonsterCancel[];
  /** 効かない状態異常 (docs/25 §12 の statusResist。D-PARTY-002 §12 のボスの糸口)。ここにある状態は付与されず
   *  「きかなかった」になる。未指定は全部効く。 */
  statusResist?: readonly StatusId[];
  /** 効かない属性 (battle-element-immunity.ts)。その属性の攻撃 (物理・呪文・どうぐ) は 0 倍。無属性は効く。 */
  immune?: readonly Element[];
  /** HP が減ると自爆する (能力 'selfDestruct'。battle-self-destruct.ts)。tell = 前のターンに出す前ぶれ、name = 技名。
   *  below (最大HP の割合。既定 0.3) を下回った手番に前ぶれ、つぎの手番で味方みんなに物理の大技 (power 倍。既定 2.2) を打って倒れる。 */
  selfDestruct?: { name: string; tell: string; below?: number; power?: number };
  /** 防御属性 (#455 / docs/25 §1)。被弾時の属性相性に使う。未指定 = 無属性 (常に等倍)。
   *  キャスターが弱点を突く駆け引きの導線 (賢者/魔法使いの属性撃ち分けが機能する)。 */
  element?: Element;
  /** すべての魔法を無効化 (メタル系。DQ 準拠)。true だと fixedDamage/doMagic が最小 1 になる。
   *  物理は flatDef で 1 に沈むが、魔法は def 無視のため別途この旗で止める。 */
  resistAllMagic?: boolean;
  /** **この敵の想定プレイヤーレベル** (#536)。省略時は `TIER_LEVEL[tier]`。
   *
   *  tier は 3 段階しかないので、そのままだと敵の強さと XP が 3 バケツに丸まる。
   *  DQ3 は序盤 4 XP → 中盤 35 → 終盤 12200 と**連続的に伸びる**のに対し、
   *  3 段階だと tier1 内 (2〜7 XP) と tier2 内 (34〜52) の間に断絶ができる。
   *
   *  敵ごとに想定レベルを持たせることで、**同じ tier の中でも「弱い敵/強い敵」の階段**を
   *  作れる (スライム Lv1 → ヒカリダケ Lv5 のように)。tier は「どのエリアに出るか」の
   *  括りとして残し、強さと XP はこの値で決まる。 */
  level?: number;
  /** **tier 倍率を通さない実効 def** (メタル系専用)。
   *
   *  通常 def は `stats` の比率 × tier 倍率で決まるが、メタル系の「通常攻撃は常に 1・
   *  会心 (def 無視) のみ貫通」という識別子は**どのレベルの相手にも成立**しなければ壊れる。
   *  比率経由だと tier1 倍率で潰れて Lv1 の戦士にすら殴り倒されてしまうため、ここだけ
   *  実効値を直接指定する。最大 atk (Lv50 の将軍 103) × atkCoef を defCoef で割った値
   *  値は **DQ2 のメタルスライム/はぐれメタルと同じ 255** に揃える。DQ の式
   *  `(攻撃力 − 守備力/2)` は攻撃力が守備力の半分を下回ると 0 になり、本作の
   *  `atk*0.9 − def*0.45` も同じ 2:1 なので、255 なら atk 127 以下の全員が 0 になる
   *  (最高の Lv50 将軍でも atk 103) = 会心のみが道。 */
  flatDef?: number;
  /** 魔石を落としたときの数の上書き (整数。D-MATERIAL-001)。省略時は mana-stones.ts の式。落とすかどうかは確率 (#1069)。 */
  stones?: number;
  /** **ストーリー専用** (D-STORY-009)。ランダム遭遇・「このあたり多い」・tier の判定・
   *  しらべるの地方素材には出さない。ボスなど、戦闘定義 (world.story の battles) からだけ戦う敵。 */
  storyOnly?: boolean;
  /** **会心のパッシブ** (D-EARLY-004)。ふつうの攻撃がこの確率 (0〜1) で会心になる。敵は持っていなければ会心を出さない
   *  (会心の式 critBase + うん はプレイヤーと仲間だけ)。強い敵・めずらしい敵・一部のボスに 1/32〜1/16 くらい。 */
  critChance?: number;
  /** **地方の帯** (D-BALANCE-003・D-T2ENTRY-001。`bandForRegion`)。tier1 は 1 = ふたばのまわり、2 = ほむら、3 = こだま。
   *  tier2 は 1 = 入口 (50・42)、2 = かすみ (43)。ここに書いた帯の地方にだけ出る (帯なし = 0 の地方には帯にかかわらず出る)。省略はどの帯にも出る。 */
  bands?: readonly number[];
}

/**
 * 素材カタログ (Step2 の装備素材)。
 *
 * `key: true` は**だいじなもの** (シナリオアイテム、#426/#545)。素材と違い
 * ひきとってもらえず、**負けても失わない** — 失うと進行不能になりうるため。
 */
export interface ItemDef {
  name: string;
  key?: boolean;
  /** 店と どうぐの一覧に出す 1 行 (D-ITEM-001)。 */
  desc?: string;
  /** 店で買える品だけ。素材はその店の値札の素材 (装備と同じ)。 */
  price?: { power: number; materials: number };
  /** この tier 以上の街の店に並ぶ。 */
  shopTier?: 1 | 2 | 3 | 4 | 5 | 6;
  /** 戦闘で使えるどうぐ (1 回きりの MP のいらないとくぎ)。対象は effects の target から導く。
   *  だいじなもの (key) は effects を空にする: なくならず、反応する敵 (MonsterDef.itemReaction) にだけ効く (D-BOSSITEM-001)。 */
  battle?: { effects: SkillEffect[] };
  /** カジノの景品 (D-CASINO-001)。店の品ぞろえ・置きアイテムには出せない (price・shopTier は付けられない)。 */
  casinoOnly?: boolean;
  /** **貴重なもの** (D-REVIVE-001)。店には並ばず (isShopForbiddenItem)、負けても失わない。宝箱・ボス・魔石の交換で手に入る。 */
  precious?: boolean;
}

/** ことだまの羽ペン (D-WORLD-POST-001)。どうぐ → 「かく」で投稿のシートが開く。 */
export const KOTODAMA_PEN_ID = 'kotodama-pen';
export const KOTODAMA_PEN: ItemDef = { name: 'ことだまの羽ペン', key: true, desc: 'ことばを空へとどける (Bluesky に投稿)' };

export const ITEMS: Record<string, ItemDef> = {
  herb: { name: 'やくそう' },
  'sky-dew': { name: 'そらのしずく' }, // MP 回復薬。青空の朝露 (世界観準拠の命名)
  'sky-feather': { name: 'そらのはね' }, // 最後に立ち寄った街へ帰還 (フィールド専用)
  // 属性の魔石 (D-MATERIAL-001)。きまりは mana-stones.ts。どうぐのレコードに無くても item-data が足す。
  'stone-earth': { name: '地の魔石' },
  'stone-water': { name: '水の魔石' },
  'stone-fire': { name: '火の魔石' },
  'stone-wind': { name: '風の魔石' },
  'stone-void': { name: '空の魔石' },
  // 本筋の だいじなもの (かすみの 3 か所・いしだたみの蔵に置いてある。敵は落とさない)。
  'dusk-wing': { name: 'よいやみのきれはし', key: true },
  'crimson-spore': { name: 'べにいろのくすり', key: true },
  // ワールドの中から Bluesky に投稿する だいじなもの (D-WORLD-POST-001)。冒険のはじめから持っていて、何度でも使える。
  [KOTODAMA_PEN_ID]: KOTODAMA_PEN,
  // カジノの景品 (D-CASINO-001)。パーティの画面で仲間 1 人の名前を変える。
  'name-tag': { name: 'なまえのふだ', desc: 'なかま 1人の なまえを かえられる', casinoOnly: true },
  // カジノの景品 (D-CASINO-001。ふっかつのはね の代わり)。戦闘で 味方みんなの HP を 4 わり回復。
  'holy-water': { name: 'せいなるみず', desc: 'みかた みんなの HPを やく60 かいふく', casinoOnly: true, battle: { effects: [{ kind: 'heal', amount: 60, target: 'allAllies' }] } },
};

/** **全モンスター。コードには持たない** (D-MONSTER-001)。正は管理者 PDS の world.monsters レコードで、
 *  読み込み (`setMonsterOverrides`) が参照を保ったまま中身を入れ替える器。読み込むまでは 0 体 (戦闘なし)。 */
export const MONSTERS: readonly MonsterDef[] = [];

export const MONSTERS_BY_ID: Record<string, MonsterDef> = {};

/** **顔ぶれが揃っている最大の tier** (#536)。`tierForDanger` はここまでにクランプする。
 *  tier を 8 段階に広げても敵が追いつかないと「毎回同じ敵しか出ない帯」や
 *  「プールが空で `summonMonster` が落ちる帯」ができる。敵を足せば自動的に上が解放される。
 *  3 体を下限にするのは、地域相性 (`favoredMonsterFor`) が意味を持つ最小数だから。 */
export let MAX_POPULATED_TIER: Tier = computeMaxPopulatedTier();

function computeMaxPopulatedTier(): Tier {
  let max: Tier = 1;
  for (const t of [1, 2, 3, 4, 5, 6, 7, 8] as const) {
    if (MONSTERS.filter((m) => m.tier === t && !m.storyOnly).length >= 3) max = t;
    else break;
  }
  return max;
}

/** モンスターをレコードで差し替えたとき (#419) に呼ぶ。ESM の live binding で
 *  import 側にも新しい値が見える。 */
export function recomputeMaxPopulatedTier(): void {
  MAX_POPULATED_TIER = computeMaxPopulatedTier();
}

/** **XP の決まり** (D-XP-001)。XP = TIER_XP_SCALE[tier] × 強さ^XP_STRENGTH_EXP × (めずらしい・逃げる の倍率)。
 *  強さ (`monsterStrength`) は戦闘で実際に使う値 (monsterCombatant: その敵の Lv・tier の倍率・下駄を通した HP/atk/def/agi) から出す。
 *  指数 0.45: 強さが 2 倍なら XP は約 1.4 倍。0.6 (手の xp を両対数で合わせた傾き) だと最弱の そらいろスライム が 3 → 2 に下がり、
 *  「少し強いのに 3 は解せない」(オーナー) と逆になるので、弱い敵の XP を残す側に寄せた。 */
const XP_STRENGTH_EXP = 0.45;

/** tier ごとの倍率。**tier の中で道のふつうの敵の XP の合計が D-XP-001 の前 (手で付けていた値) と同じ**になるよう合わせた
 *  = レベルの上がる速さを保つ (本編を歩く sim で 街に着く Lv は前後で同じ)。tier1 だけ 1.15 倍 (強い敵に XP を寄せたぶん、
 *  ふたばの弱い敵が減らないように)。tier をまたいで 1 本の式にしないのは、いまのデータでは tier3/4 の敵が
 *  実際の強さで tier2 の強い敵と並ぶため (1 本だと tier3/4 の XP が 3 割減る)。tier7/8 は敵がいないので tier6 と同じ。
 *  tier3 は D-BALANCE-004 で敵を強くした (monsterTierScale) ぶん 0.854 → 0.7033 に下げ、tier3 の XP の合計を前と同じ 178 にした。
 *  D-BALANCE-005 で tier3〜6 の倍率を上げたぶん、tier3 0.7033 → 0.5288・tier4 1.0177 → 0.7518・tier5 0.8448 → 0.6661・
 *  tier6 0.9087 → 0.7747 に下げ、道のふつうの敵の XP の合計を前と同じ (178・312・419・531) にした。tier7/8 は tier6 と同じ。
 *  D-SUPPORT-002 で tier2〜6 の敵の HP を上げ 1 戦を長くした (monsterTierScale)。XP の合計を前と同じにしただけでは、戦いが長く
 *  負けも増えたぶん 本編を歩いて街に着く Lv が 2〜4 下がった (やまねこ 26 → 22)。そこで道のふつうの敵の XP の合計を
 *  前の 1.25 倍 (tier2)・1.4 倍 (3)・1.5 倍 (4)・1.6 倍 (5)・1.7 倍 (6) にし、着く Lv を前と ±1 にした
 *  (tier2 0.3853・tier3 0.6562・tier4 0.9858・tier5 0.8354・tier6 1.0307。tier7/8 は tier6 と同じ)。
 *  D-T3ALLY-001 で tier3・4 の道の敵の倍率を下げた (強さ 約 1/4・1/5) ぶん、tier3 0.6562 → 1.1341・tier4 0.9858 → 1.7362 に上げ、
 *  道のふつうの敵の XP の合計を前と同じ (249・468) にした。 */
const TIER_XP_SCALE: Record<Tier, number> = { 1: 0.3898, 2: 0.3853, 3: 1.1341, 4: 1.7362, 5: 0.8354, 6: 1.0307, 7: 1.0307, 8: 1.0307 };

/** めずらしい敵 (spawnWeight < 1) の倍率。会えたときの見返り。 */
const RARE_XP_BONUS = 1.5;
/** 逃げる敵 (能力 'fleer') の倍率。倒す前に逃げられることがあるぶん。 */
const FLEER_XP_BONUS = 2;

/** 戦闘で実際に使う値から出す **敵の強さ** (D-XP-001)。
 *  (HP + まもり) × こうげき × (1 + すばやさ × agiDodgeScale)。
 *  HP + まもり = 倒すのに要る手間 (まもりは 1 発ごとに def×defCoef 削る)、こうげき = 1 ターンの被ダメ、
 *  すばやさ = こちらの攻撃をよける割合。HP の分散は掛けない (variance 0)。 */
export function monsterStrength(def: MonsterDef): number {
  const c = monsterCombatant(def, 0, () => 0.5);
  return (c.maxHp + c.def) * c.atk * (1 + c.agi * BATTLE_TUNING.agiDodgeScale);
}

/** 強さから出す XP (D-XP-001。`def.xp` の上書きが無いときに使う)。1 以上の整数。 */
export function strengthXp(def: MonsterDef): number {
  const rare = (def.spawnWeight ?? 1) < 1 ? RARE_XP_BONUS : 1;
  const fleer = isFleer(def) ? FLEER_XP_BONUS : 1;
  return Math.max(1, Math.round(TIER_XP_SCALE[def.tier] * monsterStrength(def) ** XP_STRENGTH_EXP * rare * fleer));
}

/** 勝利時に得る XP。def.xp があればそれ (ストーリーの敵・メタル系などの個別上書き)、無ければ strengthXp。
 *  未知 id は BATTLE_TUNING.xpWin にフォールバック。world / 試練の両方でこれを使う。 */
export function battleXpFor(monsterId: string): number {
  const def = MONSTERS_BY_ID[monsterId];
  if (!def) return BATTLE_TUNING.xpWin;
  return def.xp ?? strengthXp(def);
}

/**
 * 挑戦する試練の tier を自動で決める (UI に難易度選択は出さない)。
 * - 初挑戦 (戦績 0) は必ず tier1 (手習い) = やさしい敵。
 * - 以降は seed から決定的に抽選。プレイヤーレベルが低いうちは tier3 が出ない。
 */
export function pickTrialTier(seed: number, playerLevel: number, totalBattles: number): Tier {
  if (totalBattles <= 0) return 1;
  const r = createRng((seed ^ 0x7f4a7c15) >>> 0)();
  if (playerLevel < 5) return r < 0.6 ? 1 : 2;
  if (r < 0.25) return 1;
  if (r < 0.65) return 2;
  return 3;
}

/** tier = エリアの **想定プレイヤーレベル** (#518/#509)。
 *
 *  モンスターの `stats` は職と同じ **合計 100 の比率**なので、プレイヤーと同じ成長式
 *  `statBase + statGrow*(lv-1)` に載せないとスケールが合わない。#518 でプレイヤー側を
 *  「比率 × 伸び率」に変えた結果、Lv1 の atk が 25 → 1〜8 に下がり、旧スケール
 *  (比率 × 0.72〜1.36) のままのモンスターが**桁違いに強い**状態になっていた。これが
 *  「序盤から敵が強すぎる」(#509) の構造的な原因。
 *
 *  tier をレベルで表すことで、プレイヤーの成長レンジ (Lv1→30 で約 8 倍) と同じ幅を
 *  モンスター側も持てる。**プレイヤーのレベルには追従しない = エリア固定難易度**
 *  (「自分の強さに合わせて敵も強くなるのはダメ」) は不変。 */
export const TIER_LEVEL: Record<Tier, number> = { 1: 1, 2: 4, 3: 8, 4: 13, 5: 19, 6: 26, 7: 34, 8: 42 };

/** tier 内の微調整。tier1 は明確に弱め (Lv1 の 5 連戦生存が健全な水準)。
 *
 *  **`MONSTER_POWER` との役割分担**: こちらは **tier ごと**の相対難易度 (「このエリアは
 *  想定レベルより少し優しい/厳しい」)、`MONSTER_POWER` は **全モンスター共通**の出力補正
 *  (職とモンスターの profile 配分の違いを吸収する係数)。特定エリアだけ調整したいときは
 *  こちら、戦闘全体のテンポを変えたいときは `MONSTER_POWER` を触る。 */
const TIER_STRENGTH: Record<Tier, number> = { 1: 0.72, 2: 0.85, 3: 1.0, 4: 1.0, 5: 1.0, 6: 1.0, 7: 1.0, 8: 1.1 };

/** モンスター全体の出力倍率 (#509)。
 *
 *  職の profile は合計 100 を atk/def/agi/int/luk に**配分**するので、戦士でも atk は 25 程度。
 *  一方モンスターは utility (int/luk) に予算を割く必要がないため atk に偏り、あおおには
 *  126 中 66 (52%) が atk = 戦士の 2.6 倍。同じ倍率で並べると**殴り合いが 2 ターンで終わる**
 *  大味な戦闘になり、序盤ほど事故死が増える (= 「敵が強すぎる」の体感)。
 *
 *  profile の形 (敵ごとの個性) は保ったまま、出力だけを職と同水準に均す係数。0.5 で
 *  「想定レベルのプレイヤーが 5〜7 ターンで勝ち、HP を 3〜4 割持っていかれる」水準になる。 */
const MONSTER_POWER = 0.5;

/** モンスターの強化倍率。**プレイヤー/ジョブのレベルには追従しない = 固定強度**
 *  (「自分の強さに合わせて敵も強くなるのはダメ」)。tier は
 *  エリアの固定難易度で、プレイヤーが強くなれば相対的に楽になる。後半の難易度は
 *  レベル追従ではなく「エリアごとに強い敵を配置」で作る。将来エンドコンテンツで追従を
 *  戻すなら、tier 限定でここに足す。 */
/** この敵の想定プレイヤーレベル。個体指定 (`level`) があればそれ、無ければ tier の代表値 (#536)。 */
function monsterLevelOf(def: MonsterDef): number {
  return def.level ?? TIER_LEVEL[def.tier];
}

function monsterLevelFactor(def: MonsterDef): number {
  const t = BATTLE_TUNING;
  return (t.statBase + t.statGrow * (monsterLevelOf(def) - 1)) * TIER_STRENGTH[def.tier] * MONSTER_POWER * roadScale(def).stat;
}

/** 道の敵の tier ごとの倍率 (BATTLE_TUNING.monsterTierScale)。ストーリーの敵 (storyOnly) は 1 体ずつ level で決めるので掛けない。 */
function roadScale(def: MonsterDef): { stat: number; hp: number } {
  return def.storyOnly ? { stat: 1, hp: 1 } : monsterTierScaleFor(def.tier);
}

/** モンスターの HP。`def.hp` は職の vit と同じ **たいりょく相当の生値** として扱い、
 *  プレイヤーと同じ `hpBase + vit * hpVitScale` に載せる (#518)。旧実装は hp をそのまま
 *  絶対 HP にしていたので tier2 (22〜28) → tier3 (24〜30) とほぼ伸びず、上位ほど瞬殺される
 *  = レベルを上げる意味が薄い状態だった。 */
function monsterMaxHp(def: MonsterDef): number {
  // メタル (flatDef) の HP はデータの値そのまま (D-METAL-001)。会心か確定ダメージの武器で削る数なので、tier の倍率もレベルの式も通さない。
  if (def.flatDef !== undefined) return Math.max(1, def.hp ?? 1);
  const t = BATTLE_TUNING;
  const g = t.statBase + t.statGrow * (monsterLevelOf(def) - 1);
  // hp 省略時に stats[1] (まもり **比率**) を「たいりょく生値」として流用すると、メタル系の
  // ような極端な比率 (240) で HP が暴発する。現状は全モンスターが hp を明示しており到達
  // しない (「全モンスターが hp を持つ」テストで固定) が、安全側の既定値に倒しておく。
  return Math.max(1, Math.round(t.hpBase + (def.hp ?? MONSTER_DEFAULT_VIT) * g * t.hpVitScale * roadScale(def).hp));
}

/** `MonsterDef.hp` 省略時の たいりょく 既定値。tier1 の敵 (5〜14) の下限側に合わせた控えめな値。 */
const MONSTER_DEFAULT_VIT = 8;

/** 地域相性の重み (favor 対象のモンスターをこの倍率で優遇)。3 = そのモンスターが
 *  約 6 割 (残り 2 種が各 2 割) で出る = 地域の顔が立つ水準。 */
const AFFINITY_WEIGHT = 3;

/** 受注中の討伐依頼の敵 (focus) 1 種がしめる遭遇の割合 (D-EARLY-001)。0.45 = 5 体の依頼が 1 人でおよそ 11 戦。 */
const FOCUS_SHARE = 0.45;
/** focus の敵をあわせた割合の上限。ほかの敵も出つづける (同じ地方で討伐依頼を 2 つ受けたら 4 割ずつ)。 */
const FOCUS_TOTAL_MAX = 0.8;

/** 討伐依頼で出やすくできる敵か。逃げる敵 (fleer) は討伐依頼の的にできない (quest-data の検証) ので外す。
 *  めずらしい敵 (spawnWeight<1) も依頼を受けている間は出やすくなる (D-BALANCE-003: 依頼の敵は必ず見つかる)。 */
function focusable(def: MonsterDef): boolean {
  return !isFleer(def);
}

/** 逃げる敵 (能力 'fleer') か。 */
export function isFleer(def: MonsterDef): boolean {
  const abilities = def.abilities ?? (def.ability ? [def.ability] : []);
  return abilities.includes('fleer');
}

/** focus の敵の重みを、それぞれ FOCUS_SHARE (合計 FOCUS_TOTAL_MAX まで) になるまで上げる。もとの重みより下げない。 */
function withFocus(pool: readonly MonsterDef[], weights: number[], focus: readonly string[] | undefined): number[] {
  const hit = pool.map((m) => !!focus?.includes(m.id) && focusable(m));
  const n = hit.filter(Boolean).length;
  const others = weights.reduce((a, w, i) => (hit[i] ? a : a + w), 0);
  if (n === 0 || others <= 0) return weights;
  const share = Math.min(FOCUS_SHARE, FOCUS_TOTAL_MAX / n);
  const target = (share * others) / (1 - n * share);
  return weights.map((w, i) => (hit[i] ? Math.max(w, target) : w));
}

/** ランダム遭遇の候補 (ストーリー専用の敵は除く)。band (地方の帯。`bandForRegion`) を渡すと、その帯に出る敵だけ。
 *  0 は帯なし。帯に 1 体もいなければ tier 全体 (データの検証で各帯 3 体以上にしてある)。 */
export function randomPool(tier: Tier, band = 0): MonsterDef[] {
  const all = MONSTERS.filter((m) => m.tier === tier && !m.storyOnly);
  if (band <= 0) return all;
  const inBand = all.filter((m) => !m.bands || m.bands.includes(band));
  return inBand.length > 0 ? inBand : all;
}

/** その tier (と帯) で affinity が最も出やすくするモンスター (地域相性の「○○が多い」導線用)。 */
export function favoredMonsterFor(tier: Tier, affinity: number, band = 0): MonsterDef | undefined {
  const pool = randomPool(tier, band);
  if (pool.length === 0) return undefined; // モンスター未読込 (0 体)。名前のヒントを出さない
  return pool[((affinity % pool.length) + pool.length) % pool.length];
}

/**
 * tier のプールからモンスターを選ぶ。affinity (地域の相性 = regionAffinity) が指定
 * されると `pool[affinity % pool.length]` を AFFINITY_WEIGHT 倍で重み付け抽選する
 * (同じ tier でも地域ごとに顔ぶれが変わる = ドロップ素材も偏る)。
 * index 方式なので favor 対象は必ず実在し、相性が死ぬ地域が無い (レビュー ★★★)。
 */
export function summonMonster(
  tier: Tier,
  playerLevel: number,
  seed: number,
  jobLevel = 1,
  affinity?: number,
  /** HP/MP の分散 (±割合)。0 のとき従来どおり固定 (rng も引かないので試練/既存テスト
   *  の乱数ストリームは不変)。world は BATTLE_TUNING.monsterVitalsVariance を渡す。 */
  variance = 0,
  /** 群れの追加の敵を選ぶとき、入れられる敵だけにしぼる (D-PARTY-001。fleer・レアを除く)。 */
  only?: (def: MonsterDef) => boolean,
  /** 受注中の討伐依頼の敵 id (questEncounterFocus)。プールにいる敵だけ出やすくなる (D-EARLY-001)。 */
  focus?: readonly string[],
  /** 地方の帯 (bandForRegion。0 = 帯なし)。 */
  band = 0,
): { def: MonsterDef; combatant: Combatant } {
  let pool = randomPool(tier, band);
  // よく出る敵は、しぼる前のプールで決める (「よく出る敵」の表示・主の敵と同じ敵)。しぼって外れたら相性の重みなし。
  const favoredId = affinity === undefined ? undefined : favoredMonsterFor(tier, affinity, band)?.id;
  // しぼって空なら、しぼらないプールのまま (下の帯に繰り下げない)。
  if (only && pool.some(only)) pool = pool.filter(only);
  // **プールが空でも落とさない。** 落とすと edge の handleMove が 500 になり、
  // プレイヤーは**その場から一歩も動けなくなる** (遭遇はサーバー権威で、移動の応答が
  // 戦闘開始を含むため)。データ側の検証 (tier1 の 3 体下限) で普通は起きないが、
  // 「データが壊れていたら移動不能」という壊れ方は許されないので、**近い下の帯に
  // 繰り下げて**遭遇を成立させる。tier1 まで空なら全プールから選ぶ。
  for (let t = tier - 1; pool.length === 0 && t >= 1; t--) {
    pool = randomPool(t as Tier);
  }
  if (pool.length === 0) pool = MONSTERS.filter((m) => !m.storyOnly);
  if (pool.length === 0) {
    // MONSTERS 自体が空 (検証をすり抜けた最悪ケース)。それでも移動は殺さない。
    throw new Error('モンスターが 1 体もいない (world.monsters レコードを確認)');
  }
  const rng = createRng((seed ^ 0x51ed270b) >>> 0);
  // 出現重み = spawnWeight (default 1) × affinity 補正 (favor 対象を重く)。ただし
  // レア敵 (spawnWeight<1) は favor 対象にしない = どの地域でもごく稀のまま
  // (地域相性で「はぐれメタルが出やすい街」を作らない — レビュー ★★)。重み付き累積抽選 (決定的)。
  const weights = withFocus(pool, pool.map((m) => {
    const w = m.spawnWeight ?? 1;
    return w * (m.id === favoredId && w >= 1 ? AFFINITY_WEIGHT : 1);
  }), focus);
  const total = weights.reduce((a, b) => a + b, 0);
  let pick = rng() * total;
  let idx = 0;
  for (; idx < pool.length; idx++) {
    pick -= weights[idx]!;
    if (pick < 0) break;
  }
  const def = pool[Math.min(idx, pool.length - 1)]!;
  // 固定強度: プレイヤー/ジョブレベルに追従しない。factor は tier のみ、
  // 平坦成長 (flatLevelGain) も与えず、HP の level 項も固定 1 にする。playerLevel/jobLevel 引数は
  // 呼び出し文脈として残すが強度計算には使わない (将来のエンドコンテンツ追従の受け皿)。
  void playerLevel;
  void jobLevel;
  return { def, combatant: monsterCombatant(def, variance, rng) };
}

/** healer の 1 回の回復量。固定値 (healAmount) が最優先。無ければ maxHp × healRatio (省略時 BATTLE_TUNING.healerHealRatio)。
 *  1 人戦 (resolveTurn) と群れ (resolveTurnMulti) の両方がこれを使う。 */
export function monsterHealAmount(def: MonsterDef | undefined, maxHp: number): number {
  return def?.healAmount ?? Math.round(maxHp * (def?.healRatio ?? BATTLE_TUNING.healerHealRatio));
}

/** モンスター def から戦闘値 (Combatant) を作る。tier 固定強度 (factor) + 明示 HP/MP 上書き +
 *  遭遇ごとの分散ジッター。variance=0 のときは rng を引かない (乱数ストリームを従来と一致させ
 *  テスト/決定論を保つ)。summonMonster (tier 抽選) と、模擬戦の敵指定の双方から使う。 */
export function monsterCombatant(def: MonsterDef, variance: number, rng: () => number): Combatant {
  const factor = monsterLevelFactor(def);
  // モンスターは tier 係数の乗算 (プレイヤーとは別式)。HP/MP は明示値 (全モンスターが持つ)。
  const ms = monsterStats(def.stats, factor, def.tier);
  const c = makeCombatant(
    withCharacterNames(def.name), // 名前の差し込み {c:id} (D-CHAR-001)。edge の戦闘の文もこの名前を使う
    ms,
    Math.round(BATTLE_TUNING.hpBase + ms[1] * BATTLE_TUNING.hpVitScale), // 明示 hp が無い敵のみ (直後に上書き)
    Math.round(BATTLE_TUNING.mpBase + ms[3]),
  );
  // HP/MP を明示している敵はその値で上書き (プレイヤーと同じ完全ステータス — 導出に頼らない)。
  // tier 倍率を通さない (メタル系)。ダメージ 0 が許されるのはこの旗が立つ相手だけ。
  if (def.flatDef !== undefined) { c.def = def.flatDef; c.ironDef = true; }
  c.maxHp = monsterMaxHp(def); c.hp = c.maxHp;
  // MP は 1 体ずつ手で設計された絶対値なのでそのまま使う (tier 倍率を掛けると、tier 差が
  // 既に値自体に入っているぶんと二重計上になる)。HP は monsterMaxHp が別途担当。
  if (def.mp !== undefined) { c.maxMp = Math.max(0, def.mp); c.mp = c.maxMp; }
  if (variance > 0) {
    const jitter = () => 1 + (rng() * 2 - 1) * variance;
    c.maxHp = Math.max(1, Math.round(c.maxHp * jitter())); c.hp = c.maxHp;
    c.maxMp = Math.max(0, Math.round(c.maxMp * jitter())); c.mp = c.maxMp;
  }
  // 属性・魔法耐性 (#455)。属性相性はキャスターの弱点突き、resistAllMagic はメタルの魔法無効。
  if (def.element !== undefined) c.element = def.element;
  if (def.resistAllMagic) c.resistAllMagic = true;
  if (def.statusResist?.length) c.statusResist = [...def.statusResist];
  if (def.critChance) c.critChance = def.critChance;
  if (def.immune?.length) c.immuneElements = [...def.immune];
  c.monsterId = def.id; // マルチ戦闘で敵個体ごとに ability/spell を引く (#453)
  return c;
}
