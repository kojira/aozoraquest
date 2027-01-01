/**
 * ゲーム経済の権威 state (docs/21-server-authority §4.1/§6)。
 *
 * サーバーアカウントの repo に **ユーザー DID をキーにした 1 レコード/人**で持つ。
 * ユーザーはこの repo に書けない = 偽造不可。二重使用防止は swapRecord (CAS) + 本モジュールの
 * **read-modify-write 契約** (レビュー ★★★) で担保: CID 不一致 (InvalidSwap) 時は最新を再読込 →
 * 副作用を再評価 → 再 put、をループする (楽観ロック)。
 *
 * 読み取りは public getRecord (SERVER_PDS_URL/SERVER_DID、認証不要)。**書き込みは M2.5 の OAuth
 * (DPoP) トークン経由** (server-pds)。ユーザー由来のリクエストは書き込みトークンを持てない。
 */
import { dropShieldIfHandsExceeded, KOTODAMA_PEN_ID, EQUIPMENT_BY_ID, GEAR_SLOTS, isGeneratedRecruitId, partyDefsOf, recruitById, withoutLegacyMaterials, WORLD_MAP_ID, worldOverlay, type AllyMode, type GearSelection, type PartyRecruit } from '@aozoraquest/core';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import { getRecord } from './pds';
import { readServerRepo } from './oauth-store';
import { ServerWriteError, type ServerPdsEnv } from './server-pds';
import { casRecordLoop } from './cas-record';
import { decodeRecordNumbers } from './record-numbers';
import { adminNsidRoot, type WorldAuthoringEnv } from './world-authoring';

/**
 * 権威 state の collection (D-ENV-002)。**Worker env で dev と本番を分ける**:
 * dev エッジ (ADMIN_NSID_ENV="dev") = `app.aozoraquest.dev.gameState`、本番 = `app.aozoraquest.gameState`。
 * world.* と同じ 1 つの規則 (`adminNsidRoot`)。リクエストの Origin では決めない — Origin の無い
 * 呼び出しや偽の Origin でも、dev エッジが本番の state に触れないため。ローカル (127.0.0.1) は
 * dev エッジを叩くので dev と同じ collection を使う。
 */
export function gameStateCollection(env: GameStateEnv): string {
  return `${adminNsidRoot(env)}.gameState`;
}
export const GAME_STATE_VERSION = 1;

/**
 * **XP の区切り世代** (#534)。この値と `GameState.xpEpoch` が違う state は、
 * `normalizeState` が `jobXp` を一度リセットする (全員 Lv1 から再スタート)。
 *
 * **`version` を使ってはいけない。** `readModifyWrite` は書き込みのたびに `version` を
 * 現在値で上書きするので、片道の移行マーカーにならない。実際に困るのは 2 つ:
 *
 * - 旧コードと新コードが同じレコードを書く期間がある (当時は dev と本番が同じ権威レコードを
 *   共有していた。D-ENV-002 で collection を env ごとに分けた)。旧コードが 1 歩動くたびに
 *   旧 version が刻まれ、次に新コードで開くと **jobXp がまた 0 になる**
 * - 本番をロールバックすると同じことが起きる
 *
 * `xpEpoch` は旧コードが知らないフィールドだが、`{...cur}` のスプレッドで保存されるので
 * 一度書けば残る = 移行が二度走らない。
 */
export const XP_EPOCH = 1;

export { MAX_OPENED_SPOTS } from '@aozoraquest/core';

/** 権威 state の読み書きに必要な env (OAuth トークン KV + collection を決める ADMIN_NSID_ENV)。
 *  読み書きとも repo はトークン由来で一致。 */
export type GameStateEnv = ServerPdsEnv & Pick<WorldAuthoringEnv, 'ADMIN_NSID_ENV'>;

/** 所持装備の 1 個体 (#551 段階 2)。rkey は制作時に client が採番した冪等キーと同じ値で、
 *  ユーザー PDS 側の記帳レコードと対応づけるために持つ。 */
export interface OwnedPiece {
  rkey: string;
  itemId: string;
  /** 強化値 (+N)。サーバーが抽選/合成して決めた値だけが入る。 */
  level: number;
}

/** 出品中の 1 品 (D-MARKET-001)。id は出品者の端末が決める rkey。品を戻すときは pieceRkey で pieces に戻す。 */
export interface MarketListing {
  id: string;
  town: { x: number; y: number };
  pieceRkey: string;
  itemId: string;
  level: number;
  price: number;
  /** サーバーの時刻 (epoch 秒)。 */
  listedAt: number;
}

/** 買う途中の預かり (D-MARKET-001 §2)。op は買い手の端末が決めた rkey。 */
export interface MarketHold {
  op: string;
  listingId: string;
  seller: string;
  town: { x: number; y: number };
  itemId: string;
  level: number;
  price: number;
  /** 預かった時刻 (epoch 秒)。 */
  at: number;
}

export interface PartyState {
  ids: string[];
  hp?: Record<string, number>;
  mp?: Record<string, number>;
  /** ギルドで入れた生成の仲間の定義と経験値 (D-PARTY-002)。ids にいる人だけ。 */
  members?: PartyRecruit[];
  /** なじみ (名前つきの冒険者) の経験値 (§11)。無ければ主人公のジョブ Lv から。 */
  xp?: Record<string, number>;
  /** その日 (JST) に入れた候補の id。日付が変わったら捨てる。 */
  met?: { day: string; ids: string[] };
  /** はずしたなじみの id (もう紹介しない)。 */
  parted?: string[];
  /** その日にギルドごとに引き直した回数 (§10)。日付が変わったら捨てる。 */
  rerolls?: { day: string; byGuild: Record<string, number> };
  /** 仲間との きずな (0〜150。D-PARTY-004)。ids にいる人だけ。 */
  bond?: Record<string, number>;
  /** 回復で上がる きずな の端数 (最大 HP の千分率で 0〜249)。 */
  bondHeal?: Record<string, number>;
  /** 仲間ごとの さくせん (♥2) ／めいれい (♥3)。無い＝おまかせ (D-PARTY-004)。 */
  mode?: Record<string, AllyMode>;
  /** 仲間の装備 (主人公の gearSel と同じ形。D-PARTY-004 §6)。ids にいる人だけ。品は pieces のまま (外せば もちもの に戻る)。 */
  gear?: Record<string, GearSelection>;
  /** なまえのふだ で付けた名前 (D-CASINO-001)。ids にいる人だけ。 */
  names?: Record<string, string>;
  /** ギルドの貸し出し (D-T2HUB-001。core の guild-issued-gear.ts)。ids にいる人だけ。もちもの (pieces) に無い品で、うれない。
   *  自分の品を着た部位の貸し出しは返す (party-gear.ts)。はずすと消える (party-route の keep)。 */
  issued?: Record<string, GearSelection>;
}

/** 全快にした party (hp/mp を消す。ほかはそのまま)。party が無ければ undefined のまま。 */
export function healedParty(party: PartyState | undefined): PartyState | undefined {
  if (!party) return undefined;
  const { hp: _hp, mp: _mp, ...rest } = party;
  return { ...rest, ids: [...party.ids] };
}

/** 休んだ party (宿屋・街・そらのはね・主人公のレベルアップ)。生きている仲間だけ全快し、**倒れた仲間 (HP 0) は倒れたまま** (D-REVIVE-001)。
 *  起こすのは ほこら・目覚めの祈り・生き返らせるどうぐ だけ。負けて町へ戻るときは healedParty (全員全快)。 */
export function restedParty(party: PartyState | undefined): PartyState | undefined {
  if (!party) return undefined;
  const { hp: _hp, mp: _mp, ...rest } = party;
  const down = Object.fromEntries(Object.entries(party.hp ?? {}).filter(([id, v]) => v <= 0 && party.ids.includes(id)));
  return { ...rest, ids: [...party.ids], ...(Object.keys(down).length ? { hp: down } : {}) };
}

/** 倒れている仲間の id (party.hp が 0)。 */
export function downedIds(party: PartyState | undefined): string[] {
  return (party?.ids ?? []).filter((id) => (party?.hp?.[id] ?? 1) <= 0);
}

/** 仲間の Lv が上がった内訳 (決着の応答に載せる)。 */
export interface AllyLevelUp { id: string; name: string; from: number; to: number }

/**
 * 戦闘に出た仲間 (fought のうち、いまも ids にいる人) に、1 人ぶんの経験値 share を足す (D-PARTY-002 §11)。
 * 生成の仲間は members[].xp、なじみは xp[id]。Lv が上がった人を返す。fallbackLevel は xp の無いなじみの Lv。
 */
export function partyWithBattleXp(party: PartyState | undefined, fought: readonly string[], share: number, fallbackLevel: number): { party: PartyState | undefined; leveled: AllyLevelUp[] } {
  if (!party || share <= 0) return { party, leveled: [] };
  const gains = (id: string) => fought.includes(id) && party.ids.includes(id);
  const before = partyDefsOf(party, recruitById, fallbackLevel);
  const members = party.members?.map((m) => (gains(m.id) ? { ...m, xp: m.xp + share } : m));
  const xp = { ...party.xp };
  for (const d of before) if (gains(d.id) && !isGeneratedRecruitId(d.id)) xp[d.id] = d.xp + share;
  const next: PartyState = { ...party, ...(members ? { members } : {}), ...(Object.keys(xp).length ? { xp } : {}) };
  const leveled = partyDefsOf(next, recruitById, fallbackLevel).flatMap((a) => {
    const from = before.find((b) => b.id === a.id)?.level ?? a.level;
    return gains(a.id) && a.level > from ? [{ id: a.id, name: a.name, from, to: a.level }] : [];
  });
  return { party: next, leveled };
}

export interface GameState {
  /** どのユーザーの state か (監査用。rkey は DID のハッシュなので値に DID を残す)。 */
  did: string;
  /** あおぞらパワー残高。 */
  power: number;
  /** 冒険 XP (プレイヤーレベル)。 */
  playerXp: number;
  /** ジョブ別 XP。 */
  jobXp: Record<string, number>;
  /** 素材インベントリ (item id → 個数)。 */
  materials: Record<string, number>;
  /** @deprecated 装備中の gear id。**どこからも書き込まれない死んだフィールド** (emptyState が [] に
   *  初期化するだけ)。装備の実効値は gearSel が単一の出所。**戦闘に渡さないこと** — gearSel と併せて
   *  渡すと同じ装備が二重加算される経路だった (#511 で core 側も gear 優先に修正)。
   *  既存 state との互換のためフィールド自体は残す。 */
  gear: string[];
  /** 装備中の個体 (強化値つき GearSelection)。client がミラー送信。戦闘の実効装備はこちら (#377)。 */
  gearSel?: GearSelection;
  /** 位置。 */
  x: number;
  y: number;
  /** 戦闘をまたいで持続する HP/MP (docs/19)。未設定は全快で開始。 */
  carryHp?: number;
  carryMp?: number;
  /** パーティの仲間 (D-PARTY-001)。ids は入れている順 (主人公は含めない)。hp/mp に値の無い仲間は全快。
   *  主人公の carryHp/carryMp と同じところ (宿屋・街・そらのはね・負け) で hp/mp を消す。 */
  party?: PartyState;
  /** 持ち込み消費アイテム (やくそう / そらのしずく)。 */
  herbs?: number;
  tonics?: number;
  /** 最後に立ち寄った街 (敗北時の帰還先)。街に入るたびに更新。 */
  lastTown?: { x: number; y: number };
  /** 撃破済みタイル ("x,y") の集合 (その 30 分枠内で再エンカウントさせない = 同一敵の無限狩り防止)。 */
  defeated?: string[];
  /** defeated が属する 30 分エンカウント枠。枠が変わったら defeated をリセットする。 */
  defeatedWindow?: number;
  /** 適用済みの XP 申告の冪等キー (`kind:key`)。直近 `MAX_CLAIM_KEYS` 件のリング。
   *  同じ投稿/クエスト承認で二重に XP が積まれるのを防ぐ (#534。詳細は xp-claim.ts)。 */
  xpClaims?: string[];
  /** XP の区切り世代 (#534)。`XP_EPOCH` と違えば `normalizeState` が jobXp をリセットする。
   *  version と別に持つ理由は `XP_EPOCH` の doc を参照 (片道マーカーが要る)。 */
  xpEpoch?: number;
  /** 日次ボーナスを出した日 (UTC の YYYY-MM-DD)。サーバーの時計で決める (#551)。 */
  claimDay?: string;
  /** 連続投稿日数。**サーバーが数える** — client の申告を使わない。 */
  streakDays?: number;
  /** 申告済みの投稿のうち最も新しい `createdAt` (ms)。**これより古い投稿は申告できない**。
   *  冪等キーのリングが溢れたあとの再送を塞ぐ (#551。詳細は xp-claim.ts)。 */
  lastPostAt?: number;
  /** 処理済みのお店操作の冪等キー (`craft:<rkey>` / `sell:<rkey>` / `forge:<rkey>`)。
   *  直近 `MAX_SHOP_OPS` 件。再送・二重送信で二重に課金/入金しないため (#551。詳細は shop.ts)。 */
  shopOps?: string[];
  /** **所持している装備の個体** (#551 段階 2)。`/api/shop/craft` と `/api/shop/forge` だけが作る。
   *  以前は個体がユーザー PDS の `craft` レコードにあり、しかも `/api/world/gear` が
   *  client の申告を**所持の検証なしで**保存していたため、`{weapon:{id:'wp-shogun-high',plus:99}}`
   *  を送るだけで戦闘に効いた。ここに無い個体は装備できない。 */
  pieces?: OwnedPiece[];
  /** 街に出品中の品 (D-MARKET-001)。売れるか取り下げるまで残る。pieces と合わせて MAX_OWNED_PIECES まで。 */
  listings?: MarketListing[];
  /** 買っている途中の品の預かり (D-MARKET-001 §2)。パワーは引いてある。成立すれば品に、しなければパワーに戻す。 */
  marketHolds?: MarketHold[];
  /** 今いるマップ (#424)。省略 = フィールド ('world')。内部マップ (街の中・城) に居るとき id が入る。 */
  mapId?: string;
  /** 進行フラグ (#545/#426)。**サーバーだけが立てる** — client の自己申告で章が進むと
   *  クエスト解禁も報酬も破られる。シナリオのイベント条件が揃うと edge が追加する。 */
  flags?: string[];
  /** 開けた宝箱・取ったキラキラの id (D-CHEST-001)。フラグと分けて覚える (フラグは古い順に
   *  切り捨てられ、溢れると章の進行が壊れる)。上限 `MAX_OPENED_SPOTS`。切り捨てない。 */
  openedSpots?: string[];
  /** 進行中のゲーム内クエスト (#423)。討伐数は勝利時に edge が数える。 */
  activeQuests: Array<{ id: string; progress: number }>;
  /** 達成済みクエスト id (再受注させない)。全履歴を追記のみで保持 (#709)。 */
  questsDone?: string[];
  /** 戦闘で勝った回数 (冒険者ランクのしきい。D-RANK-002)。決着の書き込みで edge が +1 する。 */
  battleWins?: number;
  /** 冒険者ランク (D-RANK-002)。ギルドの依頼を報告したときだけ edge が rankAfterGuildReport で書く (下げない)。
   *  無ければ 1 (勝った回数は 0 から数えるので、前からの state も しきいで数えなおすと 1)。 */
  adventurerRank?: number;
  /** カジノのコイン (D-CASINO-001)。サーバーだけが増減する。上限 CASINO_COIN_MAX。パワーには戻せない。 */
  casinoCoins?: number;
  /** 処理済みのカジノ操作の rkey (直近 MAX_CASINO_OPS 件)。再送で二重に払わない。 */
  casinoOps?: string[];
  /** 直近の結果 (同じ rkey の再送に同じ結果を返す)。 */
  casinoLast?: { rkey: string; res: Record<string, unknown> };
  /** 回数の上限 (1 分・1 日 JST)。 */
  casinoRate?: { minute: number; perMinute: number; day: string; perDay: number };
  /** 毎日のコインを受け取った日 (JST)。 */
  casinoBonusDay?: string;
  /** 途中のハイロー (1 枚目と、いま賭けているコイン、続けた回数)。 */
  casinoHL?: { first: number; stake: number; step: number };
  /** 節目の状態に居る印 (dev 専用。D-BOOKMARK-001)。元のデータは `bookmarkBackup` にあり、`backup` はその控えの元の CID、`nonce` は適用ごとに変わる値 (前の戦いの決着を見分ける)。ふつうの書き込みでは消えない。 */
  bookmark?: { id: string; at: string; backup: string; nonce: string };
  version: number;
  updatedAt: string;
  /** 位置を最後に書いた時刻 (ISO)。切れた位置の署名がまだ新しいかを見る (position-resume.ts)。刻むのは readModifyWrite だけ。
   *  無い古い state は updatedAt で見る (`positionWrittenAt`)。 */
  positionAt?: string;
}

/** DID → rkey。DID には rkey 非対応文字 (`:` 等) が含まれるので、衝突と長さを避けるため
 *  sha256 の hex 32 文字にする (先頭に `u`)。決定的。DID 本体は record.value に残す。 */
export function rkeyForDid(did: string): string {
  return 'u' + bytesToHex(sha256(new TextEncoder().encode(did))).slice(0, 32);
}

export function emptyState(did: string, now: string): GameState {
  // **新規 state は現行 epoch を刻む** (#534)。刻まないと `normalizeState` が
  // 「区切り前の state」と見なして、書くたびに次の読みで jobXp が消える。
  return { did, activeQuests: [], power: 0, playerXp: 0, jobXp: {}, materials: {}, gear: [], x: 0, y: 0, xpEpoch: XP_EPOCH, version: GAME_STATE_VERSION, updatedAt: now };
}

/**
 * 権威 state を取得 (無ければ null)。読みは public getRecord (認証不要) だが、**書き込みと同じ
 * トークン由来の pdsUrl/did を repo に使う**ことで、config と書込先の食い違い (別 repo を読んで CAS が
 * 常に外れる/誤 repo へ書く) を構造的に防ぐ (レビュー ★★)。
 */
export async function readState(env: GameStateEnv, targetDid: string): Promise<{ state: GameState; cid: string } | null> {
  if (!env.OAUTH_TOKENS) throw new ServerWriteError('KV 未 binding', 'no-kv');
  const tokens = await readServerRepo(env.OAUTH_TOKENS);
  if (!tokens) throw new ServerWriteError('サーバートークン未 bootstrap (管理画面で OAuth 連携が必要)', 'not-bootstrapped');
  const rec = await getRecord<GameState>(tokens.pdsUrl, tokens.did, gameStateCollection(env), rkeyForDid(targetDid));
  return rec ? { state: normalizeState(decodeRecordNumbers(rec.value)), cid: rec.cid } : null; // 小数は文字列で書いてある (#998)
}

/**
 * 読み出した state を現行スキーマに合わせる (#534)。**読みの側で寄せる**ので、
 * 書き戻されるまで古い値が使われる期間ができない (書き込み経路にだけ移行を置くと、
 * 読むだけの画面が古い値を表示してしまう)。
 *
 * XP の区切り: `xpEpoch` が現行と違えば `jobXp` と `xpClaims` をリセットする。
 * 旧値は「移行時に焼き込んだ投稿 XP + 戦闘 XP」の混合で、新方式に持ち越すと投稿ぶんが
 * 二重に効く。過去の到達レベルは `analysis.jobLevel.xp` に残しており、
 * /me の「ベータ期間の記録」として表示する。
 */
export function normalizeState(state: GameState): GameState {
  // Unreleased single-slot progress is intentionally discarded; all unrelated state survives.
  if ('quest' in state || !state.activeQuests) {
    const { quest: _legacyQuest, ...rest } = state as GameState & { quest?: unknown };
    state = { ...rest, activeQuests: state.activeQuests ?? [] };
  }
  if (state.openedSpots && new Set(state.openedSpots).size !== state.openedSpots.length) state = { ...state, openedSpots: [...new Set(state.openedSpots)] };
  // 魔石になる前の素材は捨てる (D-MATERIAL-001。dev は誰も遊んでいないので移しかえない)。
  const materials = withoutLegacyMaterials(state.materials ?? {});
  if (materials !== state.materials) state = { ...state, materials };
  // ことだまの羽ペン (だいじなもの) を前から遊んでいる人にも渡す (D-WORLD-POST-001)。読みの側で足すので、次に書くときに残る。
  if (!state.materials[KOTODAMA_PEN_ID]) state = { ...state, materials: { ...state.materials, [KOTODAMA_PEN_ID]: 1 } };
  if ((state.xpEpoch ?? 0) >= XP_EPOCH) return state;
  // **位置も spawn に戻す。** Lv1 に戻したのに立ち位置が奥地のままだと、想定 Lv8 以上の
  // 敵に Lv1 で遭遇し、負けるたびに素材を失う死にループに入る (帰還先の lastTown も
  // その地方なので抜け出せない)。「Lv1 から再スタート」なら出発点も揃えるのが筋。
  // 持ち物・パワー・装備は触らない (XP 以外を巻き添えにしない)。
  const spawn = worldOverlay().spawn;
  return {
    ...state,
    jobXp: {},
    xpClaims: [],
    xpEpoch: XP_EPOCH,
    x: spawn.x,
    y: spawn.y,
    lastTown: { x: spawn.x, y: spawn.y },
    carryHp: undefined,
    carryMp: undefined,
    positionAt: '', // 位置をここで変えた。読めない時刻 = 前の署名では続けられない
  };
}

/** 位置を最後に書いた時刻 (ミリ秒)。読めなければ NaN。 */
export function positionWrittenAt(state: GameState): number {
  return Date.parse(state.positionAt ?? state.updatedAt);
}

const samePosition = (a: GameState, b: GameState): boolean =>
  a.x === b.x && a.y === b.y && (a.mapId ?? WORLD_MAP_ID) === (b.mapId ?? WORLD_MAP_ID) && a.lastTown?.x === b.lastTown?.x && a.lastTown?.y === b.lastTown?.y;

export interface RmwOptions {
  /** 現在時刻 (epoch 秒)。updatedAt(ISO) と DPoP/token 期限判定に使う。テストで固定可。 */
  now: number;
  /** CAS 競合時の最大リトライ回数。 */
  retries?: number;
  /** state が無いときの初期値 (移行値など)。省略時 emptyState。**state が null のときだけ**呼ばれるので、
   *  PDS 読取など非同期の移行 (§6-4) も可 (共通経路にはコストを乗せない)。 */
  init?: (did: string, nowIso: string) => GameState | Promise<GameState>;
  /** 位置の時刻を now 以外にする (position-resume.ts だけ)。 */
  positionAt?: string;
}

/**
 * read-modify-write (CAS)。`mutate` に**最新の** state を渡し、返した新 state を OAuth (DPoP) で書く。
 * InvalidSwap (別リクエストが割り込んで CID が変わった) の時は最新を読み直して mutate をやり直す。
 * → 「古い意思決定のまま上書き」して二重報酬/二重消費が通るのを防ぐ (§4.1 の契約)。
 * mutate は**副作用を持たず**、毎回新しい state を返す純関数であること (リトライで複数回呼ばれる)。
 * 書き込みトークンが無い/失効は server-pds が fail-closed に倒す (ServerWriteError)。
 *
 * **変更なしの契約 (#548)**: mutate が**受け取った state をそのまま返した**ら「何もしない」の合図で、
 * PDS には書かない (既存の state をそのまま返す)。重複申告・再受注・処理済みの店操作など、
 * 冪等に弾く経路はすべて `return cur` で表す。判定はここ 1 か所 — 各 mutate に個別の
 * 「書かない」分岐を持たせない。
 * 書かない理由は書き込み量: 1 put = サーバーアカウント repo への 1 コミットで、repo 単位で
 * 直列化される。localStorage が消えた端末が `/me` を開くたびに重複申告が最大 10 件飛ぶと、
 * 中身の変わらないコミットが 10 個積まれていた。
 * state がまだ無いとき (init から作った直後) は「変更なし」でも書く — レコードの作成自体が変更。
 *
 * **位置の時刻 (`positionAt`) は書くたびに進める。** 負けて同じ街へ戻るなど、値が変わらない位置の書き込みは比べても分からず、
 * 1 か所でも進め忘れると、切れた署名で負ける前の場所へ戻れてしまう。位置を決めない書き込みだけが `readModifyWriteInPlace` を使う。
 */
export function readModifyWrite(env: GameStateEnv, targetDid: string, mutate: (current: GameState) => GameState, opts: RmwOptions): Promise<GameState> {
  return writeGameState(env, targetDid, mutate, opts, (_current, _next, nowIso) => opts.positionAt ?? nowIso);
}

/**
 * 位置を決めない書き込み (投稿の XP・しらべる・どうぐ・買い物など)。位置の時刻を進めないので、歩いたあとに投稿して
 * 長く止まっても、見えている場所から続けられる。位置が変わっていたら、ここでも進める。
 */
export function readModifyWriteInPlace(env: GameStateEnv, targetDid: string, mutate: (current: GameState) => GameState, opts: RmwOptions): Promise<GameState> {
  return writeGameState(env, targetDid, mutate, opts, (current, next, nowIso) =>
    samePosition(current, next) && Number.isFinite(positionWrittenAt(current)) ? current.positionAt ?? current.updatedAt : nowIso);
}

async function writeGameState(
  env: GameStateEnv,
  targetDid: string,
  mutate: (current: GameState) => GameState,
  opts: RmwOptions,
  positionAt: (current: GameState, next: GameState, nowIso: string) => string,
): Promise<GameState> {
  const init = opts.init ?? emptyState;
  const nowIso = new Date(opts.now * 1000).toISOString();
  return casRecordLoop<GameState>(env, {
    collection: gameStateCollection(env),
    rkey: rkeyForDid(targetDid),
    now: opts.now,
    retries: opts.retries ?? 5,
    read: async () => {
      const rec = await readState(env, targetDid);
      return rec ? { value: rec.state, cid: rec.cid } : null;
    },
    fresh: async () => normalizeState(await init(targetDid, nowIso)),
    mutate,
    stamp: (next, current) => ({ ...next, did: targetDid, version: GAME_STATE_VERSION, updatedAt: nowIso, positionAt: positionAt(current, next, nowIso) }),
    writeWhenCreated: true, // state がまだ無いときは「変更なし」でも書く (レコードの作成自体が変更)
  });
}

/**
 * **所持している個体だけを装備として通す** (#551 段階 2)。
 *
 * それまでは client が送ってきた `GearSelection` を無検証で保存していたので、
 * `{ weapon: { id: 'wp-shogun-high', level: 99 } }` を POST するだけで戦闘に効いた
 * (PDS のレコードを偽造する必要すらなかった)。所持個体は `/api/shop/craft` と
 * `/api/shop/forge` だけが作るので、ここで突き合わせれば持っていない装備は着られない。
 *
 * スロットと品の種別が合うかは core の `gearBonusFromGear` が既に見ているので、
 * ここでは**所持と強化値**だけを正す。
 */
export function sanitizeGear(gear: GearSelection, owned: readonly OwnedPiece[]): GearSelection {
  const out: GearSelection = {};
  for (const slot of GEAR_SLOTS) {
    const sel = gear?.[slot];
    if (!sel) continue;
    // 文字列指定 (旧形式) は個体を特定できない。その品を持っていれば**最低の強化値**で通す。
    const wantId = typeof sel === 'string' ? sel : sel.id;
    const wantLevel = typeof sel === 'string' ? undefined : sel.level;
    const mine = owned.filter((p) => p.itemId === wantId);
    if (mine.length === 0) continue; // 持っていない = 装備できない
    // 強化値の指定があるなら、その値の個体を実際に持っているときだけ通す。
    const hit = wantLevel === undefined
      ? mine.reduce((a, b) => (a.level <= b.level ? a : b))
      : mine.find((p) => p.level === wantLevel);
    if (!hit) continue;
    out[slot] = { id: hit.itemId, level: hit.level };
  }
  // 手数の権威検証 (#609): 両手武器 + 盾 (または両手盾 + 武器) は直 POST でも通さない。
  // 武器を残して盾を落とす (core と同じ判断 — 表示と権威がずれない)。
  return dropShieldIfHandsExceeded(out, (v) => EQUIPMENT_BY_ID[typeof v === 'string' ? v : v.id]);
}
