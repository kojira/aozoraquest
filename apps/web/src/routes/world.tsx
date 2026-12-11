import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { AllyMode, DiagnosisResult, HeroClass } from '@aozoraquest/core';
import {
  tierForRegion,
  withCharacterNames,
  BATTLE_TUNING,
  canSeeEnemyVitals,
  equippedCounts,
  bandForRegion,
  favoredMonsterFor,
  jobLevelFromXp, partyCapacity,
  playerCombatant,
  playerLevelFromXp,
  regionFavorAffinity,
  regionOf,
  statVectorToArray,
  terrainAt,
  townAt,
  worldOverlay,
  interiorById,
  interiorShopAt,
  interiorTerrainAt,
  nextStoryTown,
  heroClassOf,
  isNovice,
  NOVICE_NAME,
} from '@aozoraquest/core';
import { useSession } from '@/lib/session';
import { setJobXpFromServer, useJobXp, xpOfJob } from '@/lib/use-job-xp';
import { saveWorldState } from '@/lib/world-state';
import { serverGear, serverPartyGear, serverPartyMode, worldServerEnabled, type ScenarioMessage, type ServerEncounter, type ServerOwnedPiece } from '@/lib/world-server';
import { ShopModal } from '@/components/shop-modal';
import { CasinoModal } from '@/components/casino-modal';
import { useCasino } from '@/lib/use-casino';
import { PartyGearModal } from '@/components/party-gear-modal';
import { resolveGear } from '@/lib/gear';
import { useWorldScroll, type WorldScrollStep } from '@/lib/use-world-scroll';
import { WORLD_PREVIEW_ENABLED } from '@/lib/world-preview';
import { Avatar } from '@/components/avatar';
import { WorldBattleControls, battleOverlayZ } from '@/components/world-battle-controls';
import { EncounterWipe, type WipePhase } from '@/components/encounter-wipe';
import { DoorFade, type DoorFadePhase } from '@/components/door-fade';
import { VirtualStick } from '@/components/virtual-stick';
import { useWorldTextSelectGuard } from '@/lib/world-text-select';
import { WorldMapModal } from '@/components/world-map-modal';
import { DialogueWindow } from '@/components/dialogue-window';
import { npcDialogueLines } from '@/lib/npc-image';
import { scenarioDialogueLines } from '@/lib/scene-dialogue';
import { partyStatusTargets, StatusModal } from '@/components/status-modal';
import { JobGuideBookModal } from '@/components/job-guide';
import { WorldHud, HUD_Z } from '@/components/world-hud';
import { WorldMenu, type WorldMenuCommand } from '@/components/world-menu';
import { ItemsModal, InventoryModal } from '@/components/world-item-modals';
import { useWorldPost } from '@/lib/use-world-post';
import { FeatherModal } from '@/components/feather-modal';
import { WelcomeBlessingOverlay, notifyWelcome } from '@/components/welcome-blessing';
import { WELCOME_POWER, ONBOARDING_DONE_KEY } from '@/lib/onboarding-reset';
import { questLogEntries, rankProgress } from '@/lib/game-quest';
import { QuestLogModal } from '@/components/quest-log-modal';
import { PartyModals } from '@/components/party-modal';
import { FieldSkillModal, fieldHealSkills } from '@/components/field-skill-modal';
import { fieldMembers, useFieldHeal } from '@/lib/use-field-heal';
import { useAllyOrders } from '@/lib/battle-ally-orders';
import { guildReception } from '@/lib/npc-talk';
import { guildMetKey, npcTalkPortrait } from '@/lib/guild-greeting';
import { useLatestRef } from '@/lib/use-latest-ref';
import { useWorldKeyboardWalk } from '@/lib/use-world-keyboard-walk';
import { useWorldInventory } from '@/lib/use-world-inventory';
import { useNpcQuestTalk } from '@/lib/use-npc-quest-talk';
import { hudRankLabel, rankLine, withRankOnLast } from '@/lib/adventurer-rank-view';
import { useInnTalk } from '@/lib/use-inn-talk';
import { piecesFromServer, shopTownAt, useWorldShop } from '@/lib/use-world-shop';
import { useMarket } from '@/lib/use-market';
import { useWorldBattle } from '@/lib/use-world-battle';
import { useWorldSound } from '@/lib/sound/use-world-sound';
import { soundPlayer } from '@/lib/sound/sound-player';
import { worldSound } from '@/lib/sound/world-sound-scene';
import { SoundMuteButton } from '@/components/sound/sound-mute-button';
import { beginEncounter, useWorldMove } from '@/lib/use-world-move';
import { useWorldFieldItems } from '@/lib/use-world-field-items';
import { searchMenuLabel } from '@/lib/placed-search-text';
import { useWorldLoad, type WorldLoadErr } from '@/lib/use-world-load';
import { WorldMapLayer } from '@/components/world-map-layer';
import { WorldMenuHint } from '@/components/world-menu-hint';
import { openingLines, starterHandoffLines } from '@/lib/world-opening';
import { HALF, MENU_HINT_DONE_KEY, TILE, VIEW, dangerLabel, fieldLocationLabel, seesFieldDanger, type Vitals } from '@/lib/world-view';


/**
 * あおぞらワールド (docs/19-overworld.md) — 散歩 + 遭遇プレビュー。
 *
 * - 16×16 ビューポート、1 タップ 1 マス、トーラス wrap。
 * - **HP/MP は戦闘をまたいで持続**。街に立ち寄ると全回復 + その街が
 *   「最後に立ち寄った街」= 敗北時の帰還先になる。フィールドでどうぐを使える。
 * - 野外戦闘は試練と同じ機構で **1 戦 = パワー 1 消費 + 戦闘レコード + XP/素材の報酬**
 *   (パワー不足だと遭遇しない = 散歩だけならタダ)。遭遇判定自体はまだプレビュー
 *   (Math.random)。PR-W3 で移動ごと Worker (署名付き seed) に置換。dev 環境限定。
 *
 * 責務ごとの分割: 移動 (use-world-move) / NPC 会話とクエスト (use-npc-quest-talk) /
 * 戦闘 (use-world-battle) / なんでも屋とそうび (use-world-shop) / どうぐ・しらべる
 * (use-world-field-items) / 初期ロード (use-world-load) / マップ描画 (world-map-layer)。
 */

/** 本番 (WORLD_PREVIEW_ENABLED=false) ではプレースホルダだけを出す。ワールドの hooks
 *  (初期ロードの書き込み・そうびの写しの POST など) は WorldScreen 側にあり、ゲートが
 *  有効なときだけマウントされるので、/world 直打ちでも副作用は走らない。 */
export function World() {
  if (!WORLD_PREVIEW_ENABLED) {
    return (
      <div>
        <h2>あおぞらワールド</h2>
        <p style={{ color: 'var(--color-muted)' }}>準備中…もう少し待っててね。</p>
        <Link to="/spirit">← ブルスコンのところへ戻る</Link>
      </div>
    );
  }
  return <WorldScreen />;
}

function WorldScreen() {
  useWorldTextSelectGuard();
  const session = useSession();
  const navigate = useNavigate();
  const agent = session.agent ?? null;
  const did = session.did ?? null;
  const [ws, setWs] = useState<Vitals | null>(null);
  const [scrollStep, setScrollStep] = useState<WorldScrollStep | null>(null);
  const { layerRef: scrollLayerRef, padding: scrollPadding } = useWorldScroll(ws, scrollStep);
  const [loadErr, setLoadErr] = useState<WorldLoadErr>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [notice, setNotice] = useState<string | null>(null); // 進めない/回復などの一行メッセージ
  // 地図入手は次の歩行で消える notice に置かず、読了まで表示する。
  const [mapAcquisition, setMapAcquisition] = useState<string | null>(null);
  const mapAcquisitionRef = useRef(false);
  const waitForFreshDirectionRef = useRef(false);
  const guildExitBlockedRef = useRef(false);
  /** 進行フラグ (#545)。**サーバーが正** — 立てるのは edge だけで、ここは表示用の写し。 */
  const flagsRef = useRef<string[]>([]);
  /** 戦闘中に届いたシナリオのお知らせ (#545)。戦闘の窓は使えないので、
   *  リザルトを閉じてマップに戻ってから出す。 */
  const pendingNoticesRef = useRef<ScenarioMessage[]>([]);
  /** 溜まったシナリオのお知らせをマップの窓で出す。**戦闘を閉じた直後に呼ぶ** —
   *  戦闘中に出しても窓が描画されず、発火済みのお知らせは二度と返らないので消える。 */
  const flushScenarioNotices = useCallback(() => {
    const list = pendingNoticesRef.current;
    if (list.length === 0) return;
    pendingNoticesRef.current = [];
    setScenarioTalk(list);
  }, []);
  /** シナリオのお知らせ窓 (地の文。npcId のある行はその NPC が話す。#907)。 */
  const [scenarioTalk, setScenarioTalk] = useState<ScenarioMessage[] | null>(null);
  const [onboarding, setOnboarding] = useState(false);
  const onboardingRef = useRef(false);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [playerName, setPlayerName] = useState('');
  // **ジョブ XP は権威 state 由来** (#534)。analysis.jobLevel.xp は凍結済みなので読まない。
  // **共有キャッシュ (use-job-xp) を使う** — ここだけ独自 state を持つと、戦闘で上げた直後に
  // /me を開いたとき戦闘前の LV が出る (SPA なので module キャッシュはリロードまで残る)。
  const { jobXp: serverJobXp } = useJobXp();
  // **権威 state のパワー残高**。報酬の可否 (rewarded) はこの値で決まるので、
  // client 側の points (PDS の viaPosts 由来) ではなくこちらを表示する。
  // 両者がずれていると「画面には残っているのに報酬が出ない」という見えない失敗になる。
  const [serverPower, setServerPower] = useState<number | null>(null);
  // **deps の狭い callback から読むための ref。** searchHere / onCraft は deps に
  // serverPower を入れていないので、直接参照すると初回生成時の null を掴んだままになる
  // (この形の退行を実際に出した — 「パワーが たりない」が一度も出ず常に通信エラーになった)。
  const serverPowerRef = useLatestRef(serverPower);
  const [statusOpen, setStatusOpen] = useState(false);
  const [jobBookOpen, setJobBookOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuHint, setMenuHint] = useState(() => {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem(MENU_HINT_DONE_KEY) !== '1';
    } catch {
      return false;
    }
  });
  const dismissMenuHint = useCallback(() => {
    setMenuHint(false);
    try { localStorage.setItem(MENU_HINT_DONE_KEY, '1'); } catch { /* private mode */ }
  }, []);
  const [itemsOpen, setItemsOpen] = useState(false);
  const [invOpen, setInvOpen] = useState(false);
  const [questLogOpen, setQuestLogOpen] = useState(false);
  const [partyOpen, setPartyOpen] = useState(false);
  const [skillOpen, setSkillOpen] = useState(false);
  const [searchMsg, setSearchMsg] = useState<string | null>(null);
  const [featherOpen, setFeatherOpen] = useState(false);
  const [showStarter, setShowStarter] = useState(false);
  // リセット (= 実際に +20 を付与した経路) からの入場か。祝福セリフ/演出の有無を実付与と
  // 一致させるための旗。入場時に sessionStorage マークから確定する。
  const [starterBlessed, setStarterBlessed] = useState(false);
  /** 診断。undefined = まだ読んでいない、null = 無い (見習い。D-DIAG-GATE-001)。 */
  const [diag, setDiag] = useState<DiagnosisResult | null | undefined>(undefined);
  const inventory = useWorldInventory();
  const { herbStock, tonicStock, featherStock, materialsRef, materialsView } = inventory;
  /** エンカウント演出 (DQ1 風ワイプ)。cover 中はマップの上でタイルが閉じ、覆い切ったら
   *  バトル画面に差し替えて reveal で開く。支払い通信が長い場合は hold でつなぐ。 */
  const [wipe, setWipe] = useState<WipePhase | null>(null);
  /** 街の出入りの演出 (#626)。戦闘の渦巻きとは別の、白い光のフェード。 */
  const [doorFade, setDoorFade] = useState<DoorFadePhase | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mapRef = useRef<HTMLDivElement>(null);
  const mapSvgRef = useRef<SVGSVGElement>(null);
  const [tilePx, setTilePx] = useState(24);
  const [mapOpen, setMapOpen] = useState(false);
  /** 移動中フラグ。移動は毎回サーバー往復するので、連打で並行 serverMove が飛ばないよう塞ぐ。 */
  const moveBusyRef = useRef(false);
  /** 歩きの列が返事を待っている間 true (moveBusyRef も立つが、歩く入力は止めない。D-MOVE-PERF-001)。 */
  const walkingRef = useRef(false);
  // サーバー権威の位置トークン (署名済み)。毎歩これを渡し、新トークンを受け取る。初回は undefined
  // (サーバーが gameState から再同期する)。位置はトークンが権威なので歩行では PDS を触らない = 高速。
  const tokenRef = useRef<string | undefined>(undefined);
  const wsRef = useLatestRef(ws);
  // 決着コールバックは deps が狭いので、archetype / did は ref 経由で最新を読む (上記の理由)。
  // 主人公の職。診断が無い・職が不正なら見習い (edge と同じ heroClassOf)。読み終えるまでは null。
  const archetype: HeroClass | null = diag === undefined ? null : heroClassOf(diag);
  const novice = isNovice(archetype);
  const archetypeRef = useLatestRef<string | null>(archetype);
  const didRef = useLatestRef<string | null>(did);
  /** 制作の記帳に残す luk。combat (装備込み) から下で毎レンダー更新する。 */
  const lukRef = useRef(0);

  // 状態保存 (2 秒デバウンス + unmount 時に確定)
  const scheduleSave = useCallback(() => {
    if (!agent) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      saveTimer.current = null;
      const s = wsRef.current;
      if (s) void saveWorldState(agent, s);
    }, 2000);
  }, [agent, wsRef]);

  // 会話・受注の後の戦闘 (D-STORY-009)。戦闘フックは会話フックの後に作られるので ref でつなぐ。
  const startEncounterRef = useRef<(encounter: ServerEncounter) => void>(() => {});
  // クエストの報酬の装備 (D-RARE-GEAR-001)。店のフックは後で作られるので ref でつなぐ。
  const questPiecesRef = useRef<(pieces: ServerOwnedPiece[]) => void>(() => {});
  const talk = useNpcQuestTalk({
    agent, moveBusyRef, tokenRef, flagsRef, materialsRef, applyServerMaterials: inventory.applyServerMaterials,
    setServerPower, setNotice, waitForFreshDirectionRef, startEncounterRef, archetypeRef, onPieces: useCallback((p: ServerOwnedPiece[]) => questPiecesRef.current(p), []),
    openDiagnosis: useCallback(() => navigate('/me'), [navigate]),
  });
  const { npcTalk, setNpcTalk, npcTalkRef, quest, setQuest, questPending, npcChoices, openDirectNpc, directQuestList, startStoryBattle } = talk;
  const { innTalk, innTalkRef, innBusy, innChoices, openInn, openShrine, innDone } = useInnTalk({ agent, moveBusyRef, tokenRef, wsRef, setWs, setServerPower, scheduleSave, waitForFreshDirectionRef, setParty: talk.setParty });
  const shop = useWorldShop({ agent, did, inventory, lukRef, serverPowerRef, setServerPower, tokenRef, wsRef, setNotice });
  const { shopOpen, setShopOpen, gearOpen, setGearOpen, craftedPieces, setCraftedPieces, gearRefs, setGearRefs, craftBusy, shopError, flushCraftLog } = shop;
  questPiecesRef.current = (p) => setCraftedPieces(piecesFromServer(p));
  // 中古・うる (D-MARKET-001)。店を開いたら 1 回だけ棚と自分の出品を合わせる (扉とメニューのどちらから開いても同じ)
  const market = useMarket({ agent, did, tokenRef, setServerPower, onPieces: useCallback((p) => setCraftedPieces(piecesFromServer(p)), [setCraftedPieces]), openTown: shopOpen ? shopTownAt(ws) : null });
  const casino = useCasino({ agent, tokenRef, setServerPower, applyServerMaterials: inventory.applyServerMaterials, onPieces: useCallback((p) => setCraftedPieces(piecesFromServer(p)), [setCraftedPieces]) });

  // ジョブ/レベル由来の最大値 (フィールド HP/MP バーの分母)
  const resolvedGear = archetype ? resolveGear(gearRefs, craftedPieces, archetype) : null;
  // 装備をサーバーにミラー (戦闘に反映 #377)。解決結果が変わるたび送る = 初回ロード + 装備変更を一括カバー。
  // 参照でなく内容キーで発火 (resolveGear は毎回新オブジェクトを返すため)。
  const gearKey = JSON.stringify(resolvedGear?.selection ?? null);

  useEffect(() => {
    if (!agent || !worldServerEnabled || gearKey === 'null') return;
    void serverGear(agent, JSON.parse(gearKey)).catch((e) => console.warn('[world] gear sync failed', e));
  }, [agent, gearKey]);
  // combat (装備込み) と combatBase (装備なし) は gear 引数だけが違う。base 引数を
  // 共有タプルにして「そうび +N = combat − combatBase」の不変条件を構造的に守る
  // (5 行コピペだと片方の base 導出変更で内訳が黙って壊れる — レビュー ★★)
  // 権威 state の XP がまだ読めていないうちは combat を作らない (#534)。
  // 0 に丸めて Lv1 の HP/MP を出すと、通信断が「レベルが戻された」に見えるうえ、
  // curHp が Lv1 の maxHp で頭打ちになって HP バーまで削れて見える。
  const hereJobXp = xpOfJob(serverJobXp, archetype);
  const baseArgs = archetype && hereJobXp !== null
    ? ([
        archetype,
        jobLevelFromXp(hereJobXp, archetype),
        playerLevelFromXp(diag?.playerLevel?.xp ?? 0),
        '',
        diag?.rpgStats ? statVectorToArray(diag.rpgStats) : undefined,
      ] as const)
    : null;
  const combat = baseArgs ? playerCombatant(...baseArgs, undefined, resolvedGear?.selection) : null;
  lukRef.current = combat?.luk ?? 0;
  // 装備なしの素の値 (つよさ画面の「そうび +N」内訳用)。つよさ画面を開いた時だけ
  // 計算する (World は移動/HP バー更新で頻繁に再レンダーする — レビュー ★)
  const combatBase = useMemo(
    () => (statusOpen && baseArgs ? playerCombatant(...baseArgs) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- baseArgs は下記 diag/archetype で代表
    [statusOpen, archetype, hereJobXp, diag?.playerLevel?.xp, diag?.rpgStats],
  );
  // フィールドの回復 (D-PARTY-003): 主人公と仲間の持ちこし HP/MP。
  const members = fieldMembers(combat && { ...combat, name: playerName }, archetype && hereJobXp !== null ? { archetype, level: jobLevelFromXp(hereJobXp, archetype) } : null, ws, talk.party);
  const fieldHeal = useFieldHeal({ agent, inventory, setWs, setParty: talk.setParty });
  const curHp = combat ? Math.min(ws?.hp ?? combat.maxHp, combat.maxHp) : null;
  const curMp = combat ? Math.min(ws?.mp ?? combat.maxMp, combat.maxMp) : null;

  useWorldLoad({
    sessionStatus: session.status, agent, did, retryNonce, setLoadErr, setServerPower, setQuest, flagsRef, setParty: talk.setParty, tokenRef,
    setCraftedPieces, setGearRefs, setWs, setStarterBlessed, setShowStarter, setOnboarding, onboardingRef, setNotice,
    setAvatarUrl, setPlayerName, setDiag, inventory, flushCraftLog,
  });

  const { battle, battleRef, setBattle, onBattleCommand, onMessageAdvance } = useWorldBattle({
    agent, setQuest, flagsRef, pendingNoticesRef, flushScenarioNotices, tokenRef, setWs, setNotice, scheduleSave,
    inventory, setServerPower, archetypeRef, didRef, onPieces: useCallback((p: ServerOwnedPiece[]) => setCraftedPieces(piecesFromServer(p)), [setCraftedPieces]),
    setParty: talk.setParty,
  });
  // めいれい の入力の順番 (D-PARTY-004)。主人公 → めいれい の仲間 → 送信。
  const orders = useAllyOrders(battle?.state ?? null, battle ? `${battle.battleId}:${battle.state.turn}:${battle.phase}` : '', (h, allies) => onBattleCommand(h.command, h.skillIndex, h.itemId, h.targetIndex, allies));
  // 遭遇の応答の権威のパワーと XP で HUD を合わせる (D-EARLY-003 I-05・I-12: 戦闘中の HUD が古い値のままだった)。
  const onEncounterSync = useCallback((e: ServerEncounter) => {
    if (typeof e.power === 'number') setServerPower(e.power);
    if (typeof e.jobXp === 'number' && did && archetypeRef.current) setJobXpFromServer(did, archetypeRef.current, e.jobXp);
  }, [did]);
  startEncounterRef.current = (encounter) => beginEncounter(encounter, battleRef, setBattle, setWipe, setNotice, onEncounterSync);
  // message の最後の行に着いたターン (`battleId:turn`)。それまで上枠 HP/MP は前ターンの値 (#757)。
  const [revealedBattleTurn, setRevealedBattleTurn] = useState<string | null>(null);
  const hudBattleState = battle && battle.phase === 'message' && battle.prevState && revealedBattleTurn !== `${battle.battleId}:${battle.state.turn}`
    ? battle.prevState : battle?.state;
  // 表示中の行の 自分の HP と 被弾 (#764)。ダメージの行で 上枠 HP を その時点の値にし、揺らす。
  const [lineHp, setLineHp] = useState<{ key: string; hp: number; hit: boolean } | null>(null);
  const lineHpKey = battle ? `${battle.battleId}:${battle.state.turn}` : '';
  const hudLineHp = battle?.phase === 'message' && lineHp?.key === lineHpKey ? lineHp : null;
  // BGM (D-SOUND-001): 場面 (外の地方・街と建物の中・導入・カジノ・戦闘・ボス・決着) から曲を決める。
  useWorldSound(worldSound({
    loaded: !!ws, battle, indoors: !!ws && (!!ws.mapId || !!townAt(ws.x, ws.y)), tier: ws ? tierForRegion(regionOf(ws.x, ws.y)) : 1,
    opening: !!onboarding, casino: !!casino.casinoSpot,
  }));

  // タイル実寸の追従 (アバターオーバーレイ用)
  useEffect(() => {
    const el = mapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => setTilePx(el.clientWidth / VIEW);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ws === null, battle === null]);

  useEffect(() => () => {
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      const s = wsRef.current;
      if (agent && s) void saveWorldState(agent, s);
    }
  }, [agent, wsRef]);

  const wipeRef = useLatestRef(wipe);
  const pen = useWorldPost({ agent, did, mapSvgRef, ws, setServerPower }); // ことだまの羽ペン (D-WORLD-POST-001)
  /** 入力ガード用に、開いている窓・演出の最新値を 1 つの ref で読む (deps の狭い callback から)。 */
  const overlaysRef = useLatestRef({ casinoOpen: !!casino.casinoSpot, mapOpen, shopOpen, gearOpen, statusOpen, menuOpen, itemsOpen, invOpen, questLogOpen, searchMsg, featherOpen, showStarter, skillOpen, penOpen: pen.penOpen || pen.postedLineOpen });
  // 戦闘中・リザルト表示中・地図表示中・ワイプ演出中・各窓・会話・サーバー往復中は移動不可。
  const moveBlocked = useCallback(() => {
    const o = overlaysRef.current;
    return !!battleRef.current || o.casinoOpen || o.mapOpen || o.shopOpen || o.gearOpen || !!wipeRef.current || onboardingRef.current || o.statusOpen || o.menuOpen || o.itemsOpen || o.invOpen || o.questLogOpen || o.searchMsg !== null || o.featherOpen || o.showStarter || o.skillOpen || o.penOpen
      || (moveBusyRef.current && !walkingRef.current) || !!npcTalkRef.current || !!innTalkRef.current || mapAcquisitionRef.current; // 直前の移動がサーバー往復中 (トークン連鎖を直列化)
  }, [battleRef, npcTalkRef, innTalkRef, overlaysRef, wipeRef]);
  // そらのはねの行き先えらび: 導入中・戦闘・演出・地図/店/そうび/つよさの窓では開かない。
  const featherBlocked = useCallback(() => {
    const o = overlaysRef.current;
    return onboardingRef.current || !!battleRef.current || !!wipeRef.current || o.mapOpen || o.shopOpen || o.gearOpen || o.statusOpen;
  }, [battleRef, overlaysRef, wipeRef]);

  const move = useWorldMove({
    agent, did, wsRef, setWs, setScrollStep, inputBlocked: moveBlocked, moveBusyRef, walkingRef, tokenRef, flagsRef, materialsRef,
    guildExitBlockedRef, mapAcquisitionRef, waitForFreshDirectionRef, battleRef, setBattle, setWipe, setDoorFade, setNotice,
    setMapAcquisition, setNpcTalk, openDirectNpc, openInn, openShrine, openCasino: casino.openCasino, resetShopView: shop.resetShopView, setShopOpen, scheduleSave,
    heroClassRef: archetypeRef, setParty: talk.setParty, onEncounterSync, powerRef: serverPowerRef,
  });
  const { onCoverDone, onRevealDone, onHoldTimeout, useHerbOnField, useTonicOnField, useFeatherOnField, flyToTown, searchHere } = useWorldFieldItems({
    agent, did, combat, inventory, wsRef, setWs, setNotice, scheduleSave, moveBusyRef, tokenRef, flagsRef, pendingNoticesRef, serverPowerRef, setServerPower,
    setSearchMsg, setFeatherOpen, setWipe, fieldItemBlocked: featherBlocked, setCraftedPieces, setParty: talk.setParty,
  });

  // オンボード用リセットは**設定画面**へ移設した (地図メニューから消し、新規と同じ
  // 「イントロ→手渡し→祝福」導入を辿れるようにするため)。
  // world 側は再入場時にマーク/フラグを読むだけ (WELCOME_BLESSING_PENDING_KEY / ONBOARDING_DONE_KEY)。

  // キーボード (PC)。押したままの歩調はスティックと同じ (#1066)。
  useWorldKeyboardWalk({ move, wsRef, battleRef, wipeRef, mapAcquisitionRef, waitForFreshDirectionRef });


  if (session.status === 'loading') return <p>読み込み中…</p>;
  if (session.status === 'signed-out') {
    return (
      <div>
        <h2>あおぞらワールド</h2>
        <p>ログインすると世界を歩けます。</p>
        <Link to="/onboarding"><button>ログイン</button></Link>
      </div>
    );
  }
  if (loadErr) {
    return (
      <div>
        <h2>あおぞらワールド</h2>
        <p style={{ color: 'var(--color-danger)' }}>{loadErr === 'world' ? 'せかいを読みこめませんでした。通信を確認してもう一度どうぞ。' : '現在地を読み込めなかった。通信を確認してもう一度どうぞ。'}</p>
        <button type="button" onClick={() => setRetryNonce((n) => n + 1)}>再読み込み</button>
      </div>
    );
  }
  if (!ws) return <p>世界を読み込んでいる…</p>;

  // エンカウント演出のオーバーレイ (cover/hold 中はマップの上、reveal 中はバトル画面の上)
  const wipeOverlay = wipe ? (
    <EncounterWipe
      phase={wipe}
      holdMessage="モンスターが現れようとしている…"
      onCoverDone={onCoverDone}
      onRevealDone={onRevealDone}
      onHoldTimeout={onHoldTimeout}
    />
  ) : null;

  // 戦闘はページ遷移せず「暗転したマップ枠内」で行う。
  // シーン (敵+ログ) はマップ上オーバーレイ、コマンド/リザルトはマップ下に出す。
  const inBattle = battle !== null && (wipe === null || wipe === 'reveal');

  const insideHere = ws.mapId ? interiorById(ws.mapId) ?? null : null;
  // 内部では**フィールドの街表を引かない** — 内部座標がたまたま街と重なると、
  // 街の HUD が出て「なんでも屋」が生えるのにサーバーは回復しない、という食い違いになる。
  // ただし**村の中のなんでも屋の扉**に立っているときは、その店の街として扱う (#424)。
  const innerShop = insideHere ? interiorShopAt(insideHere.id, ws.x, ws.y) : undefined;
  const town = insideHere
    ? (innerShop ? townAt(innerShop.town.x, innerShop.town.y) : null)
    : townAt(ws.x, ws.y);
  const here = insideHere ? interiorTerrainAt(insideHere, ws.x, ws.y) : terrainAt(ws.x, ws.y);
  // 地域相性: この地方で出やすいモンスター名を現地ヒントにする (相性が見えない導線対策)
  // 「このあたり」の見出しと「何が多いか」は同じ tier を見る (ラベルと中身が食い違わないように)。
  // 内部マップ (#424) の座標はローカル系なので、地域から引く危険度・敵は意味を持たない
  // (常に region 0 になる)。内部では自分の危険度設定を使い、未設定なら「敵なし」。
  const hereTier = insideHere ? ((insideHere.encounterTier ?? 1) as ReturnType<typeof tierForRegion>) : tierForRegion(regionOf(ws.x, ws.y));
  const hereBand = insideHere ? 0 : bandForRegion(regionOf(ws.x, ws.y)); // tier1 の早い帯 (D-BALANCE-003。遭遇と同じ顔ぶれ)
  const favoredMonsterName = favoredMonsterFor(hereTier, regionFavorAffinity(hereTier, regionOf(ws.x, ws.y)), hereBand)?.name; // 町の地方はテーマの属性の敵 (D-MATERIAL-001)
  // 危険度・よく出る敵は 見える職 (主人公か仲間) がいるときだけ出す (docs/25 §ジョブ特性)。
  const seesDanger = seesFieldDanger(archetype, talk.party);

  // 自分タップで開く DQ 風コマンド。街にいるときだけ「なんでも屋」を足す。
  // **フックは使わない** (この行は早期 return より後にあるので useMemo だと
  // フック数が可変になり React error #310 でクラッシュする — 2026-07-18 事故)。
  // 毎レンダー生成でも、メニューは開いている間だけマウントされるので実害は無い。
  const inTown = !!town;
  // さくせん を変える (なかま・つよさ の窓。D-PARTY-004)。
  const savePartyMode = async (id: string, mode: AllyMode | null) => { if (!agent) throw new Error('サーバーに接続できない'); talk.setParty((await serverPartyMode(agent, id, mode)).party); };
  const statusReady = !!combat && !!archetype;
  const menuCommands: WorldMenuCommand[] = [
    // 仲間の HP/MP は戦闘・宿屋のあとで変わるので、開くときに読み直す (D-PARTY-003。読めなければ前のまま)。
    { key: 'items', label: 'どうぐ', onSelect: () => { setItemsOpen(true); if (talk.party.ids.length) talk.partyLoad().catch(() => {}); } },
    // 回復のとくぎを覚えている人がいるときだけ (D-PARTY-003)。
    ...(members.some((m) => fieldHealSkills(m).length > 0) ? [{ key: 'skill', label: 'とくぎ', onSelect: () => { setSkillOpen(true); if (talk.party.ids.length) talk.partyLoad().catch(() => {}); } } as WorldMenuCommand] : []),
    { key: 'quests', label: 'クエスト', onSelect: () => setQuestLogOpen(true) },
    ...(partyCapacity(rankProgress(quest)) > 1 ? [{ key: 'party', label: 'なかま', onSelect: () => setPartyOpen(true) } as WorldMenuCommand] : []),
    // しらべるは街の外だけ (街=安全地帯で地方素材は出ない)。コストをラベルに明記
    ...(inTown ? [] : [{ key: 'search', label: searchMenuLabel(ws, flagsRef.current, inventory.openedRef.current), onSelect: () => void searchHere() } as WorldMenuCommand]),
    { key: 'gear', label: 'そうび', onSelect: () => setGearOpen(true) },
    // ちずは世界地図なので内部では出さない (#613)。内部の座標を世界地図に重ねると
    // 現在地マーカーが region 0 (左上) に出る誤表示になる。
    ...(insideHere ? [] : [{ key: 'map', label: 'ちず', onSelect: () => setMapOpen(true) } as WorldMenuCommand]),
    { key: 'inventory', label: 'もちもの', onSelect: () => setInvOpen(true) },
    // 使えないコマンドはグレーで残さず消す (なんでも屋と同じポリシー — レビュー ★★)
    ...(statusReady ? [{ key: 'status', label: 'つよさ', onSelect: () => { setStatusOpen(true); if (talk.party.ids.length) talk.partyLoad().catch(() => {}); } } as WorldMenuCommand] : []),
    { key: 'jobs', label: 'ジョブずかん', onSelect: () => setJobBookOpen(true) },
    ...(inTown
      ? [{ key: 'shop', label: 'なんでも屋', onSelect: shop.openShopFromMenu } as WorldMenuCommand]
      : []),
    // 「はじめから (管理)」は設定画面へ移設 (新規と同じ導入を辿らせるため)。ここには出さない。
  ];

  const avatarSize = Math.max(16, Math.round(tilePx * 1.15));

  return (
    <div className="world-screen" style={{ maxWidth: 560, margin: '0 auto' }}>
      {/* HUD (HP/MP + 現在地) はマップ上にオーバーレイ表示する — 縦スクロールを
          なくして没入感を上げるため。マップ外に置いて
          いた HP/MP バー・場所ヘッダーは廃止し、下記 WorldHud に集約した。 */}
      <div className="dq-window" style={{ padding: 4 }}>
        <div ref={mapRef} style={{ position: 'relative' }}>
          <svg
            ref={mapSvgRef}
            viewBox={`0 0 ${VIEW * TILE} ${VIEW * TILE}`}
            style={{ display: 'block', width: '100%', overflow: 'hidden' }}
            aria-label="ワールドマップ"
          >
            <g ref={scrollLayerRef} data-world-scroll data-world-x={ws.x} data-world-y={ws.y}>
              <WorldMapLayer at={ws} scrollPadding={scrollPadding} flags={flagsRef.current} opened={inventory.openedRef.current} />
            </g>
            <ellipse
              cx={HALF * TILE + TILE / 2}
              cy={HALF * TILE + TILE * 0.8}
              rx={TILE * 0.34}
              ry={TILE * 0.14}
              fill="rgba(0,0,0,0.3)"
            />
          </svg>
          <div
            style={{
              position: 'absolute',
              left: `${((HALF + 0.5) / VIEW) * 100}%`,
              top: `${((HALF + 0.5) / VIEW) * 100}%`,
              transform: 'translate(-50%, -55%)',
              width: avatarSize,
              height: avatarSize,
              pointerEvents: 'none',
              filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.4))',
            }}
          >
            <Avatar src={avatarUrl ?? undefined} size={avatarSize} archetype={novice ? null : archetype} />
          </div>
          {/* 仮想スティック: マップ全面がタッチ領域。十字キーの置き換え
              (十字キーはスマホで非常に操作しづらい) */}
          {/* 入手中はunmountして押しっぱなしの反復/捕捉ポインタを破棄する。 */}
          {mapAcquisition === null && <VirtualStick
            onMove={move}
            onTapSelf={() => {
              // 演出中・戦闘中はメニューを開かない。他オーバーレイ (menu/items/inv/
              // map/shop/gear/status) 中はそもそもスティックがそれらの背面シートで
              // 遮断されタップが届かないので、ここでは wipe/battle だけ見れば足りる
              // 導入/手渡し/受付中はキーボード経由の自己タップも遮断する。
              if (wipeRef.current || battleRef.current || mapAcquisitionRef.current || onboardingRef.current || overlaysRef.current.showStarter || npcTalkRef.current || innTalkRef.current) return;
              dismissMenuHint();
              soundPlayer.playSe('cursor');
              setMenuOpen(true);
            }}
          />}
          {combat && curHp !== null && curMp !== null && (
            <WorldHud
              // 戦闘中は上枠 HP/MP を「戦闘中の実 HP/MP」(battle.state.player) に追従させる。
              // ws.hp/ws.mp は戦闘終了時にしか更新されないので、それを見ると結果画面まで
              // 減らないバグになる。フィールドでは ws 由来。
              // message の最後の行までは前ターンの値 (hudBattleState)。
              hp={hudLineHp ? hudLineHp.hp : hudBattleState ? hudBattleState.player.hp : curHp}
              hitKey={hudLineHp?.hit ? `${lineHpKey}:${hudLineHp.hp}` : undefined}
              maxHp={hudBattleState ? hudBattleState.player.maxHp : combat.maxHp}
              mp={hudBattleState ? hudBattleState.player.mp : curMp}
              power={serverPower}
              // 戦闘中はランクの行を出さない (390px で戦闘の味方の段の 1 行目に重なった。D-EARLY-003 I-03)。
              rankLabel={battle ? undefined : hudRankLabel(rankProgress(quest))}
              // 仲間の HP/MP は数字だけ (D-HUD-PARTY-001)。どうぐ・つよさ と同じ members。戦闘中は 戦闘の味方の段が出すので出さない。
              allies={battle ? undefined : members.slice(1)}
              jobLabel={novice && hereJobXp !== null ? `${NOVICE_NAME} Lv${jobLevelFromXp(hereJobXp, archetype!)}` : undefined}
              maxMp={hudBattleState ? hudBattleState.player.maxMp : combat.maxMp}
              locationLabel={
                // 内部では**そのマップの名前**を出す (どこに居るか分かる唯一の手掛かり)。
                // 敵が出ない内部 (街の中・広間) では危険度も敵名も出さない。人物の名前 {c:id} は置き換える (D-CHAR-001)。
                insideHere
                  ? withCharacterNames(`🚪 ${insideHere.name}${insideHere.encounterTier !== undefined && seesDanger ? ` / ${dangerLabel(hereTier)}` : ''}`)
                  : town ? withCharacterNames(`🏘 ${town.name}`) : fieldLocationLabel(hereTier, here === 'forest', favoredMonsterName, seesDanger)
              }
              // 戦闘/リザルト中は HP/MP を暗転オーバーレイより上に出して上枠で鮮明に
              // 見せる (下段の重複バーは廃止し上枠へ一本化)。
              // 値は phase を問わず battle 優先 (上記)、レイヤー (z) だけ wipe を見る
              // inBattle を使う — wipe='cover' の一瞬は値=battle 由来 / z=HUD_Z で意図的に非対称。
              zIndex={inBattle && battle ? battleOverlayZ(battle.phase) + 1 : HUD_Z}
            />
          )}
          <SoundMuteButton />
          {menuHint && !onboarding && !showStarter && !menuOpen && <WorldMenuHint />}
          {menuOpen && <WorldMenu commands={menuCommands} onClose={() => setMenuOpen(false)} />}
          {/* 戦闘: 暗転したマップ枠内で完結 (DQ1 風。ページ遷移なし・縦スクロールなし)。
              敵+ログ+コマンド、リザルトの報酬まで全部この枠内に畳む。上枠 (paddingTop)
              は WorldHud の HP/MP 帯を空けておく。 */}
          {inBattle && battle && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                zIndex: battleOverlayZ(battle.phase), // message/result は footer より上 (全画面送り面のため)
                pointerEvents: 'auto', // 操作オーバーレイ層: 背面スティックへの貫通を吸う
                background: 'rgba(8, 10, 16, 0.92)',
                display: 'flex',
                flexDirection: 'column',
                padding: '0.5em',
                paddingTop: '2.7em', // 上枠 WorldHud (HP/MP) の帯を避ける
                overflow: 'hidden',
              }}
            >
              <WorldBattleControls
                state={orders.view ?? battle.state}
                phase={battle.phase}
                busy={battle.busy}
                showEnemyVitals={canSeeEnemyVitals(archetype)}
                resultLines={battle.resultLines ?? []}
                onCommand={orders.onCommand}
                allyOrder={orders.heading ? { heading: orders.heading, allyTurn: orders.allyTurn, onBack: orders.back, onAuto: orders.auto } : undefined}
                onAdvance={() => void onMessageAdvance()}
                prevState={battle.prevState}
                onReveal={(turn) => setRevealedBattleTurn(`${battle.battleId}:${turn}`)}
                onLineHp={(turn, hp, hit) => setLineHp({ key: `${battle.battleId}:${turn}`, hp, hit })}
              />
              {/* コマンド送信失敗 (fail-closed = 報酬なし) を戦闘画面内に表示。notice はここには出ない。 */}
              {battle.errorText && (
                <p aria-live="assertive" style={{ textAlign: 'center', fontSize: '0.8em', color: 'var(--color-danger, #ff6b6b)', margin: '0.4em 0 0' }}>
                  {battle.errorText}
                </p>
              )}
            </div>
          )}
          {/* 会話ウィンドウは**地図枠内**にオーバーレイする (DQ 風。以前は画面下端の footer 際に
              出て「マップ上」に見えなかった)。anchor="map" で、この
              position:relative の地図枠の下部に貼る。一度に出るのは 1 つ (相互にガード)。
              会話は z が戦闘オーバーレイ (OVERLAY_Z) より上なので、状態機械のガードに加えて
              !battle でも囲い、万一の同時表示で戦闘操作が塞がれる事故を防ぐ (レビュー ★★)。 */}
          {!battle && mapAcquisition !== null && !onboarding && (
            <DialogueWindow
              anchor="map"
              lines={[{ text: mapAcquisition }]}
              onDone={() => { mapAcquisitionRef.current = false; setMapAcquisition(null); }}
            />
          )}
          {!battle && npcTalk && npcTalk.guild !== 'party' && !onboarding && mapAcquisition === null && (
            <DialogueWindow
              // 段ごとに作り直さない (D-DIALOGUE-004)。setNpcTalk の新しい段で行・選択を数え直す。
              conversationStep={npcTalk}
              anchor="map"
              // 先頭の表情タグは外し、登録済みの表情画像だけ行ごとに出す (D-DIALOGUE-005)。
              // 受付のメニューは最後の行に冒険者ランクの目安を添える (行を足すと選択肢までの送りが 1 回増える。D-RANK-001)。
              lines={[...withRankOnLast(npcTalk.dialogue ?? npcDialogueLines(npcTalk.npc, npcTalk.lines), npcTalk.guild === 'menu' ? rankLine(rankProgress(quest)) : null), ...scenarioDialogueLines(npcTalk.notices ?? [])]}
              portrait={npcTalkPortrait(npcTalk.npc)}
              // 依頼は「うけますか？」に はい と答えたときだけ受注する (#659)。いいえ は閉じるだけで、
              // また話せば聞ける。受注もサーバーが正。
              busy={questPending}
              choices={npcChoices}
              onDone={() => {
                if (npcTalk.guild) {
                  try { localStorage.setItem(guildMetKey(did, npcTalk.npc.id), '1'); } catch { /* private mode */ }
                  // 選択肢が次の窓へ進めた場合、古い窓のonDoneで上書きしない。
                  setNpcTalk(current => current === npcTalk ? guildReception(npcTalk.npc) : current);
                } else if (npcTalk.directList && npcTalkRef.current === npcTalk) directQuestList(npcTalk.npc);
                else {
                  setNpcTalk(current => current === npcTalk ? null : current);
                  if (npcTalk.storyBattle) void startStoryBattle(npcTalk.npc);
                }
              }}
            />
          )}
          {!battle && innTalk && !npcTalk && !onboarding && mapAcquisition === null && (
            // 宿屋 (#766): 扉に入ったら「とまって いきますか？」。はい のときだけ edge で泊まる。
            <DialogueWindow conversationStep={innTalk} anchor="map" lines={innTalk.lines} busy={innBusy} choices={innChoices} onDone={() => innDone(innTalk)} />
          )}
          {doorFade && <DoorFade phase={doorFade} onDone={() => setDoorFade(null)} />}
          {!battle && scenarioTalk && !npcTalk && !innTalk && !onboarding && mapAcquisition === null && (
            <DialogueWindow
              anchor="map"
              lines={scenarioDialogueLines(scenarioTalk)}
              onDone={() => setScenarioTalk(null)}
            />
          )}
          {!battle && onboarding && (
            <DialogueWindow
              anchor="map"
              lines={openingLines(showStarter)}
              onDone={() => {
                setOnboarding(false);
                onboardingRef.current = false;
                try { localStorage.setItem(ONBOARDING_DONE_KEY, '1'); } catch { /* private mode */ }
              }}
            />
          )}
          {!battle && showStarter && !onboarding && (
            // 導入に続けて Blueskyちゃんが やくそう と そらのはね を手渡す (#703。以前はブルスコンが
            // 話していて、導入の話者と混ざって混乱した)。リセット (実 +20 付与) 経由のときだけ
            // 祝福のセリフを足し、読み終えた瞬間に祝福演出を出す。starterBlessed は入場時にマークから確定済み。
            <DialogueWindow
              anchor="map"
              lines={starterHandoffLines(starterBlessed)}
              onDone={() => { setShowStarter(false); if (starterBlessed) notifyWelcome({ power: WELCOME_POWER }); }}
            />
          )}
          {!battle && pen.postedLine}
          {!battle && searchMsg !== null && (
            <DialogueWindow anchor="map" lines={[{ text: searchMsg }]} onDone={() => { setSearchMsg(null); flushScenarioNotices(); }} />
          )}
        </div>
      </div>

      {/* マップ下: 戦闘/リザルトはマップ枠内で完結するので何も出さない (縦スクロール
          をなくす)。 */}
      {/* モバイルでは footer まで伸び、黒い領域からも移動できる (2 本目のスティック、タップは無反応) */}
      <div style={{ position: 'relative', flex: 1, minHeight: 0 }}>
      {/* 一時メッセージと パワーの警告だけ (操作説明は出さない)。戦闘/リザルト中は隠す */}
      {!inBattle && !onboarding && !showStarter && !npcTalk && !innTalk && (
        <>
          <p
            aria-live="polite"
            style={{ textAlign: 'center', fontSize: '0.85em', minHeight: '1.6em', margin: '0.5em 0 0' }}
          >
            {notice && <strong style={{ color: 'var(--color-fg)' }}>{notice}</strong>}
          </p>
          {/* **残高は HUD の P だけに出す。** ここに client 台帳 (points) の数字を併記すると、
              権威側と食い違ったときに同じ画面に別々の残高が並ぶ。遭遇判定はサーバーが権威 power で行う。 */}
          {archetype && (serverPower === null || serverPower < BATTLE_TUNING.powerCost) && (
            <p style={{ textAlign: 'center', fontSize: '0.72em', color: 'var(--color-muted)', marginTop: '0.4em' }}>
              {serverPower === null
                ? 'パワー残高を読み込めませんでした (通信を確認して開き直して)'
                : 'パワーがないので、勝ってもけいけんち・素材・依頼の進みはもらえません'}
            </p>
          )}
        </>
      )}
      {mapAcquisition === null && !inBattle && <VirtualStick onMove={move} inset="0 36px" showHint={false} />}
      </div>
      {mapOpen && <WorldMapModal x={ws.x} y={ws.y} regions={ws.regions} storyTown={nextStoryTown({ flags: flagsRef.current, questsDone: quest.done, activeQuests: quest.activeQuests, materials: materialsView })} onClose={() => setMapOpen(false)} />}
      {itemsOpen && (
        <ItemsModal
          herbStock={herbStock}
          tonicStock={tonicStock}
          featherStock={featherStock}
          canUse={!!combat}
          onUseHerb={useHerbOnField}
          onUseTonic={useTonicOnField}
          onUseFeather={useFeatherOnField}
          onClose={() => setItemsOpen(false)}
          members={members}
          onUseOnAlly={fieldHeal.itemOnAlly} materials={materialsView} onUseHealItem={fieldHeal.useHealItem} onWritePen={pen.openPen}
        />
      )}
      {pen.sheet}
      {skillOpen && <FieldSkillModal members={members} cast={fieldHeal.castFieldSkill} onClose={() => setSkillOpen(false)} />}
      <PartyModals guildNpc={!battle && npcTalk?.guild === 'party' ? npcTalk.npc : null} menuOpen={partyOpen} jobLevel={archetype ? jobLevelFromXp(hereJobXp ?? 0, archetype) : 1} load={talk.partyLoad} save={talk.partySave} candidates={talk.partyCandidates} reroll={talk.partyReroll} onMode={savePartyMode} onGuildClose={() => setNpcTalk(guildReception(npcTalk!.npc))} onMenuClose={() => setPartyOpen(false)} rename={casino.renameProps(materialsView, talk.setParty)} />
      {questLogOpen && <QuestLogModal entries={questLogEntries(quest, materialsView)} onClose={() => setQuestLogOpen(false)} />}
      {invOpen && (
        <InventoryModal materials={materialsRef.current} pieces={craftedPieces} onClose={() => setInvOpen(false)} />
      )}
      {featherOpen && (
        <FeatherModal
          visitedTowns={ws.visitedTowns}
          current={{ x: ws.x, y: ws.y }}
          onSelect={flyToTown}
          onClose={() => setFeatherOpen(false)}
        />
      )}
      {statusOpen && combat && combatBase && archetype && (
        <StatusModal
          hero={{ name: playerName, avatarUrl, archetype, jobLv: jobLevelFromXp(hereJobXp ?? 0, archetype), jobXp: hereJobXp ?? 0, combat, combatBase, hp: curHp, mp: curMp, gear: resolvedGear?.selection ?? {} }}
          allies={partyStatusTargets(talk.party, jobLevelFromXp(hereJobXp ?? 0, archetype))}
          rank={{ progress: rankProgress(quest), members: talk.party.ids.length }}
          onMode={savePartyMode}
          onClose={() => setStatusOpen(false)}
        />
      )}
      {jobBookOpen && <JobGuideBookModal onClose={() => setJobBookOpen(false)} />}
      {gearOpen && (
        <PartyGearModal
          archetype={archetype}
          heroName={playerName || 'あなた'}
          heroAvatarUrl={avatarUrl}
          pieces={craftedPieces}
          refs={gearRefs}
          party={talk.party}
          jobLevel={archetype ? jobLevelFromXp(hereJobXp ?? 0, archetype) : 1}
          busy={craftBusy}
          errorText={shopError}
          onDiscard={shop.onDiscard}
          onEquip={shop.onEquip}
          onUnequip={shop.onUnequip}
          saveAllyGear={async (id, gear) => { if (!agent) throw new Error('サーバーに接続できない'); talk.setParty((await serverPartyGear(agent, id, gear)).party); }}
          onClose={() => setGearOpen(false)}
        />
      )}
      {shopOpen && town && mapAcquisition === null && (
        <ShopModal
          town={town}
          townIndex={Math.max(0, worldOverlay().towns.findIndex((t) => t.x === town.x && t.y === town.y))}
          archetype={archetype}
          balance={serverPower ?? 0} // 残高は権威側が正 (#551)
          materials={materialsView}
          pieces={craftedPieces}
          // **参照している rkey 全部を保護する** (#609 レビュー)。resolved (実効) だけだと、
          // 手数で無効化中の盾が「そうび中」表示のまま きたえる で黙って燃える。
          equippedRkeys={Object.values(gearRefs ?? {}).filter((v): v is string => typeof v === 'string')}
          allyWorn={equippedCounts(Object.entries(talk.party.gear ?? {}).filter(([id]) => talk.party.ids.includes(id)).map(([who, gear]) => ({ who, gear })))}
          busy={craftBusy}
          lastAction={shop.lastShopAction}
          errorText={shopError}
          noticeText={shop.shopNotice}
          onCraft={(def) => void shop.onCraft(def)}
          onForge={(def, level, rkeys) => void shop.onForge(def, level, rkeys)}
          onSell={(materialId, count) => void shop.onSell(materialId, count)}
          onBuy={(itemId) => void shop.onBuy(itemId)}
          onExchange={(id) => void shop.onExchange(id)}
          onSellGear={(rkeys) => void shop.onSellGear(rkeys)}
          onClose={() => setShopOpen(false)}
          market={market}
          gear={resolvedGear?.selection}
        />
      )}
      {casino.casinoSpot && <CasinoModal spot={casino.casinoSpot} coins={casino.casinoCoins} power={serverPower ?? 0} actions={casino.casinoActions} pendingHighLow={casino.casinoPendingHighLow} onClose={casino.closeCasino} />}
      {wipeOverlay}
      <WelcomeBlessingOverlay />
    </div>
  );
}
