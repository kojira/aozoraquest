import { useCallback, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import type { Agent } from '@atproto/api';
import { WORLD_MAP_ID, isNovice, blockedSpotHint, casinoSpotAt, fieldMonsterAt, gateAt, gateLockedNotice, gateOpen, innAt, shrineAt, interiorById, interiorExitFor, interiorShopAt, isWalkableAt, npcAt, storyBattleById, storyBattleOpen, townAt, walkableIn, wrap, type CasinoSpot, type InteriorMap, type NpcDef } from '@aozoraquest/core';
import { serverMove, worldServerEnabled, WorldServerError, type ServerEncounter, type ServerParty } from '@/lib/world-server';
import { restedParty } from '@/lib/use-field-heal';
import { recordTownArrival, saveWorldState } from '@/lib/world-state';
import { WalkQueue, stepTriggersServerEvent } from '@/lib/walk-queue';
import type { WorldScrollStep } from '@/lib/use-world-scroll';
import type { BattlePhase } from '@/components/world-battle-controls';
import type { WipePhase } from '@/components/encounter-wipe';
import type { DoorFadePhase } from '@/components/door-fade';
import { isFutabaGuild } from '@/lib/futaba-guild';
import { guildEntryTalk, guildMetKey, takeNoviceNudge } from '@/lib/guild-greeting';
import type { NpcTalk } from '@/lib/npc-talk';
import type { WorldBattle } from '@/lib/use-world-battle';
import { DIRS, asBattleState, type Dir, type Vitals } from '@/lib/world-view';
import { soundPlayer } from '@/lib/sound/sound-player';
import { leavingTownPowerHint } from '@/lib/power-hint';

/** 遭遇を始められなかったときの画面の一言 (サーバーが封印に失敗したときも同じ。#998)。 */
export const ENCOUNTER_FAILED_NOTICE = 'モンスターの気配がしたが、戦いを始められなかった。';

/** 長く止まっていて、サーバーの保存の位置に画面を合わせたときの一言 (黙って飛ばさない。D-DEVPLAY-BUGS-004)。 */
export const POSITION_RESYNCED_NOTICE = '長く止まっていたので、前に記録した場所から再開した。';

/** 始められなかった遭遇を console.error と画面の一言で知らせる (黙って何も起きない、を作らない)。 */
export function noticeEncounterFailed(reason: string, detail: unknown, setNotice: Dispatch<SetStateAction<string | null>>): void {
  console.error(`[world] battle start failed: ${reason}`, detail);
  setNotice(ENCOUNTER_FAILED_NOTICE);
}

/** サーバーが封印した遭遇を始める (移動・会話の後・受注の後で共通)。ワイプで覆ってからバトルへ。
 *  **始められない遭遇を無言で捨てない** — 戦闘の形が壊れていると画面は止まったように見えるだけで
 *  「敵が出ない」の原因が追えない。console.error と画面の一言を出し、戦闘もワイプも始めない (歩き続けられる)。 */
/** onEncounterSync: 遭遇の応答の権威のパワーと XP を HUD に写す (D-EARLY-003)。 */
export function beginEncounter(encounter: ServerEncounter, battleRef: MutableRefObject<WorldBattle | null>, setBattle: Dispatch<SetStateAction<WorldBattle | null>>, setWipe: Dispatch<SetStateAction<WipePhase | null>>, setNotice: Dispatch<SetStateAction<string | null>>, onEncounterSync?: (e: ServerEncounter) => void): void {
  const s = encounter?.state;
  if (!encounter?.battleId || !s || !s.player || !s.monster || typeof s.turn !== 'number') {
    noticeEncounterFailed('遭遇の戦闘 state が壊れている', encounter, setNotice);
    return;
  }
  onEncounterSync?.(encounter);
  const pending = { state: asBattleState(encounter.state), busy: false, phase: 'message' as BattlePhase, battleId: encounter.battleId };
  battleRef.current = pending;
  setBattle(pending);
  setWipe('cover');
}

export interface WorldMoveDeps {
  agent: Agent | null;
  did: string | null;
  wsRef: MutableRefObject<Vitals | null>;
  setWs: Dispatch<SetStateAction<Vitals | null>>;
  setScrollStep: Dispatch<SetStateAction<WorldScrollStep | null>>;
  /** 戦闘・演出・各モーダル・会話など、移動を受け付けない状態か (全入力経路を一括ガード)。 */
  inputBlocked: () => boolean;
  moveBusyRef: MutableRefObject<boolean>;
  /** 歩きの列がサーバーに送っている間 true。moveBusyRef と違い、歩くこと自体は止めない (D-MOVE-PERF-001)。 */
  walkingRef: MutableRefObject<boolean>;
  tokenRef: MutableRefObject<string | undefined>;
  flagsRef: MutableRefObject<string[]>;
  materialsRef: MutableRefObject<Record<string, number>>;
  guildExitBlockedRef: MutableRefObject<boolean>;
  mapAcquisitionRef: MutableRefObject<boolean>;
  waitForFreshDirectionRef: MutableRefObject<boolean>;
  battleRef: MutableRefObject<WorldBattle | null>;
  setBattle: Dispatch<SetStateAction<WorldBattle | null>>;
  setWipe: Dispatch<SetStateAction<WipePhase | null>>;
  setDoorFade: Dispatch<SetStateAction<DoorFadePhase | null>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
  setMapAcquisition: Dispatch<SetStateAction<string | null>>;
  setNpcTalk: Dispatch<SetStateAction<NpcTalk | null>>;
  openDirectNpc: (npc: NpcDef) => void;
  /** 宿屋の扉に入ったら開く会話 (#766)。泊まるかは「はい」で edge に聞く。 */
  openInn: (inn: NonNullable<InteriorMap['inn']>) => void;
  /** ほこら のマスに立ったら いのるか聞く (D-REVIVE-001)。 */
  openShrine: (shrine: NonNullable<InteriorMap['shrine']>) => void;
  /** カジノの★のマスに入ったら開く窓 (D-CASINO-001)。 */
  openCasino: (spot: CasinoSpot) => void;
  resetShopView: () => void;
  setShopOpen: Dispatch<SetStateAction<boolean>>;
  scheduleSave: () => void;
  /** 主人公の職 (見習いならギルドの受付が診断をすすめる。D-DIAG-GATE-001)。 */
  heroClassRef?: MutableRefObject<string | null>;
  /** 街で休んだら 仲間も休ませる (HUD の仲間の数字。D-HUD-PARTY-001)。 */
  setParty?: Dispatch<SetStateAction<ServerParty>>;
  /** 遭遇の応答の権威のパワーと XP を HUD に写す (D-EARLY-003)。 */
  onEncounterSync?: (e: ServerEncounter) => void;
  /** 権威のパワー残高 (町を出るときの ひとこと。D-EARLY-003)。 */
  powerRef?: MutableRefObject<number | null>;
  /** 置かれた敵 (中ボスなど) のマスへ踏みこむ前の確かめ (倒れた仲間がいれば出して true。D-DEVPLAY-BUGS-002 L-08)。 */
  confirmStoryBattle?: (proceed: () => void) => boolean;
}


/** 進めないときの一文。カジノの台・カウンターなら、前に立てばよいと伝える (I-06)。 */
export function blockedNotice(mapId: string | undefined, x: number, y: number): string {
  return (mapId ? blockedSpotHint(mapId, x, y) : undefined) ?? 'そっちには進めない!';
}

// 移動は**サーバー (edge Worker) が権威判定する** (docs/21 §5 再設計)。クライアントは方向 (隣接1マス) と
// 位置トークンを送るだけで、位置も遭遇も tier も報酬もサーバーが決める = 改造してもチートできない。
// 体感を軽くするため**楽観描画** (応答を待たず即座に1マス進め、サーバー応答で照合)。
export function useWorldMove(d: WorldMoveDeps) {
  const { agent, did, wsRef, setWs, setScrollStep, moveBusyRef, walkingRef, tokenRef, flagsRef, materialsRef, guildExitBlockedRef, mapAcquisitionRef, waitForFreshDirectionRef, battleRef, setBattle, setWipe, setDoorFade, setNotice, setMapAcquisition, setNpcTalk, openDirectNpc, openInn, openShrine, openCasino, resetShopView, setShopOpen, scheduleSave, inputBlocked, heroClassRef, setParty, onEncounterSync, powerRef, confirmStoryBattle } = d;
  const queueRef = useRef(new WalkQueue());
  /** 歩きの返事を待っている間に NPC へぶつかった方向。返事でそのマスに着いたら 1 度だけ話しかけ直す (D-E2E-OPENING-001)。 */
  const pendingNpcBumpRef = useRef<Dir | null>(null);
  const moveRef = useRef<(dir: Dir) => void>(() => {});
  /** 確かめで「すすむ」を選んだ 置かれた敵のマス (つぎの 1 歩だけ確かめない)。 */
  const confirmedFixedRef = useRef<string | null>(null);
  const move = useCallback(
    (dir: Dir) => {
      // 新しい入力が来たら、待っていた NPC への話しかけは捨てる (最後の入力が勝つ)。
      pendingNpcBumpRef.current = null;
      const s = wsRef.current;
      // 戦闘中・リザルト表示中・地図表示中・ワイプ演出中は移動不可 (全入力経路を一括ガード)。
      if (!s || inputBlocked()) return;
      if (!worldServerEnabled || !agent) { setNotice('サーバーに接続できないため移動できない。'); return; }
      const { dx, dy } = DIRS[dir];
      const cur = s.mapId ? interiorById(s.mapId) ?? null : null;
      const nx = cur ? s.x + dx : wrap(s.x + dx);
      const ny = cur ? s.y + dy : wrap(s.y + dy);
      // **NPC にぶつかったら会話** (#425)。DQ の作法: 移動はせず、話しかける。
      // クエスト発注 NPC (#423) は状況で話が変わる: 未受注→依頼 (はいで受注)、
      // 進行中→達成を試みる (条件検証はサーバー)、達成済み→通常セリフ。
      // NPC は今いるマップで引く (#613)。内部マップの NPC はフィールドの同じ座標には居ない。
      const npc = npcAt(cur?.id ?? WORLD_MAP_ID, nx, ny);
      // 歩きの返事を待っている間は話しかけない (会話の操作が古いトークンを使わないように)。
      // 1 回押しただけでも捨てないよう覚えておき、返事で思ったマスに着いたら onSettled が話しかけ直す。
      if (npc && queueRef.current.active) { pendingNpcBumpRef.current = dir; return; }
      if (npc) {
        if (isFutabaGuild(npc)) {
          // 受付の真下 (扉の前) からだけ入れる。位置は NPC データから決める (Refs #718)。
          if (s.x !== npc.x || s.y !== npc.y + 1) {
            setNotice('ギルドの扉の前から入ろう。');
            return;
          }
          if (guildExitBlockedRef.current) return;
          guildExitBlockedRef.current = true;
          let met = false;
          try { met = localStorage.getItem(guildMetKey(did, npc.id)) === '1'; } catch { /* private mode */ }
          setNpcTalk(guildEntryTalk(npc, met, isNovice(heroClassRef?.current) && takeNoviceNudge()));
          return;
        }
        openDirectNpc(npc);
        return;
      }
      // 施錠中のゲート (#426) は踏む前に止める。サーバーも同じ判定をするので、
      // ここで止めないと「歩けたのに弾かれる」1 手が毎回発生する。
      const gate = gateAt(s.mapId ?? WORLD_MAP_ID, nx, ny);
      if (gate && !gateOpen(gate, flagsRef.current, materialsRef.current)) {
        soundPlayer.playSe('blocked');
        setNotice(gateLockedNotice(gate));
        return;
      }
      // 端から外へ出られるマップ (#626) は、範囲外でも止めない (サーバーが外へ出す)。
      const leaving = cur ? interiorExitFor(cur, nx, ny) : undefined;
      if (!leaving && !walkableIn(s.mapId ?? WORLD_MAP_ID, nx, ny, isWalkableAt)) {
        soundPlayer.playSe('blocked');
        setNotice(blockedNotice(s.mapId, nx, ny));
        return;
      }
      // 置かれた敵 (まだ戦える) のマスは、倒れた仲間がいれば踏む前に確かめる (D-DEVPLAY-BUGS-002 L-08)。
      const fixed = fieldMonsterAt(s.mapId ?? WORLD_MAP_ID, nx, ny);
      const fixedBattle = fixed ? storyBattleById(fixed.battleId) : undefined;
      const fixedKey = `${s.mapId ?? WORLD_MAP_ID}:${nx}:${ny}`;
      if (fixedBattle && storyBattleOpen(fixedBattle, fixed!.requireFlags, flagsRef.current) && confirmedFixedRef.current !== fixedKey
        && confirmStoryBattle?.(() => { confirmedFixedRef.current = fixedKey; moveRef.current(dir); })) return;
      confirmedFixedRef.current = null;
      // 歩きの列が先に進みすぎている・扉などの返事を待っている間は受け付けない (次の歩調でもう一度来る)。
      // NPC との会話や扉は列が空のときだけ (古いトークンで別の操作を送らない)。
      const queue = queueRef.current;
      if (!queue.canAccept()) return;
      // 楽観描画: サーバー応答を待たずに即座に1マス進める (歩行を軽快に)。位置はサーバーが権威だが
      // client/server とも同じ wrap+地形なので通常は一致する。サーバーには列で順に送る (walk-queue.ts)。
      const optimistic: Vitals = { ...s, x: nx, y: ny };
      wsRef.current = optimistic;
      setScrollStep({ x: nx, y: ny, mapId: s.mapId, dx, dy });
      setWs(optimistic);
      const barrier = !!gate || !!leaving || stepTriggersServerEvent(s.mapId, nx, ny);
      queue.push({ dx, dy, to: { x: nx, y: ny, mapId: s.mapId }, barrier }, s, {
        send: (step, token) => serverMove(agent, step.dx, step.dy, token),
        getToken: () => tokenRef.current,
        setToken: (token) => { tokenRef.current = token; },
        setBusy: (busy) => { walkingRef.current = busy; moveBusyRef.current = busy; },
        onPassed: (res) => {
          const guildAbove = res.mapId ? npcAt(res.mapId, res.x, res.y - 1) : undefined;
          if (!guildAbove || !isFutabaGuild(guildAbove)) guildExitBlockedRef.current = false;
        },
        onFailed: (e, confirmed) => {
          pendingNpcBumpRef.current = null;
          // 失敗: 楽観移動をロールバック (最後にサーバーが認めた位置へ戻す)。トークンは前回成功時のまま = 次歩で再同期される。
          const back: Vitals = { ...(wsRef.current ?? s), x: confirmed.x, y: confirmed.y };
          if (confirmed.mapId) back.mapId = confirmed.mapId; else delete back.mapId;
          wsRef.current = back;
          setScrollStep(null);
          setWs(back);
          // 409 は「戦闘中」だけでなく未診断 (診断が先に必要) もあるので code で出し分ける。
          if (e instanceof WorldServerError && e.code === 'diagnosis_required') setNotice('先に気質診断が必要だ。');
          else if (e instanceof WorldServerError && e.status === 409) setNotice('戦闘中は移動できない。');
          // 施錠ゲート (#426) はサーバーの理由をそのまま出す ('そっちには進めない' だと
          // 地形のせいだと誤解する)。
          else if (e instanceof WorldServerError && e.code === 'gate_locked') setNotice(e.message);
          else if (e instanceof WorldServerError && e.status === 400) setNotice('そっちには進めない!');
          else if (e instanceof WorldServerError && (e.code === 'timeout' || e.code === 'network')) setNotice('サーバーが応答しない。少し待ってからもう一度。');
          else { console.warn('[world] serverMove failed', e); setNotice('移動できなかった (通信エラー)。'); }
        },
        onSettled: (res) => {
          const guildAbove = res.mapId ? npcAt(res.mapId, res.x, res.y - 1) : undefined;
          if (!guildAbove || !isFutabaGuild(guildAbove)) guildExitBlockedRef.current = false;
          const cur = wsRef.current ?? optimistic;
          // 位置の合わせ直しは歩いた結果ではない: 店や扉を開かず、場所と地図だけ合わせて知らせる。
          if (res.resynced) {
            pendingNpcBumpRef.current = null;
            const { mapId: _m, ...rest } = cur;
            const back: Vitals = { ...rest, x: res.x, y: res.y, ...(res.mapId ? { mapId: res.mapId } : {}) };
            wsRef.current = back;
            setScrollStep(null);
            setWs(back);
            setNotice(POSITION_RESYNCED_NOTICE);
            scheduleSave();
            return;
          }
          const landedAsDrawn = res.x === cur.x && res.y === cur.y && (res.mapId ?? undefined) === (cur.mapId ?? undefined);
          // A correction/door/encounter stop is not another walking step. Discard the old map offset.
          if (!landedAsDrawn) setScrollStep(null);
          // 返事を待つ間にぶつかった NPC へ話しかけ直すのは、思ったマスに着き、何も起きなかった 1 歩のあとだけ。
          const npcBump = pendingNpcBumpRef.current;
          pendingNpcBumpRef.current = null;
          const replayNpcBump = npcBump !== null && landedAsDrawn && !res.encounter && !res.encounterFailed && !res.townArrival && !res.healed
            && !(res.mapId && (interiorShopAt(res.mapId, res.x, res.y) || innAt(res.mapId, res.x, res.y) || shrineAt(res.mapId, res.x, res.y) || casinoSpotAt(res.mapId, res.x, res.y)));
          if (replayNpcBump) {
            pendingNpcBumpRef.current = npcBump;
            // 列が busy を下ろしてから (会話の操作は moveBusyRef が立っていると始まらない)。間に新しい入力が来たら捨てる。
            queueMicrotask(() => {
              if (pendingNpcBumpRef.current !== npcBump) return;
              moveRef.current(npcBump);
            });
          }
          // マップの切り替え (#424)。ゲートを踏むとサーバーが mapId を返す。
          // 街到着は移動後の地形ではなく、権威側が確定したフィールド座標で扱う。
          const t = res.townArrival ? townAt(res.townArrival.x, res.townArrival.y) : null;
          let next: Vitals = { ...cur, x: res.x, y: res.y, ...(res.mapId ? { mapId: res.mapId } : {}) };
          if (!res.mapId) delete next.mapId;
          if (res.healed) { next.hp = null; next.mp = null; setParty?.(restedParty); }
          // **マップが変わったら扉の演出** (#626)。パッと切り替わると「どこへ来たのか」が
          // 分からない。戦闘の渦巻きとは別の、白い光がふわっと引くフェードにする。
          if ((res.mapId ?? null) !== (cur.mapId ?? null)) { setDoorFade('out'); soundPlayer.playSe('door'); }
          // **なんでも屋の扉に入ったら店を開く** (#424)。メニューを開かせないと
          // 店だと気づけない (実機で「なんでも屋がどこか分からない」と指摘)。
          if (res.mapId) {
            const sp = interiorShopAt(res.mapId, res.x, res.y);
            // メニュー経由と**同じ状態合わせをする** (#638 レビュー ★★★)。resetShopView 参照。
            if (sp) {
              resetShopView();
              setShopOpen(true);
              setNotice(null);
            }
          }
          // **宿屋の扉に入ったら宿の人と話す** (#766)。入るだけでは泊まらない (なんでも屋と同じ扉の作法)。
          const inn = res.mapId ? innAt(res.mapId, res.x, res.y) : undefined;
          if (inn) openInn(inn);
          const shrine = res.mapId ? shrineAt(res.mapId, res.x, res.y) : undefined;
          if (shrine) openShrine(shrine);
          const casino = res.mapId ? casinoSpotAt(res.mapId, res.x, res.y) : undefined;
          if (casino) { openCasino(casino); setNotice(null); }
          if (res.townArrival) {
            const arrival = recordTownArrival(next, res.townArrival);
            const { gained, newlyVisited } = arrival;
            next = arrival.state;
            const arrived = t ? (res.healed
              ? `「${t.name}」で休んで、すっかり元気になった!`
              : `「${t.name}」に着いた!`) : '';
            if (gained) {
              mapAcquisitionRef.current = true;
              waitForFreshDirectionRef.current = true;
              setMapAcquisition(`${arrived} ちずのかけらを手に入れた!`.trim());
              setNotice(null);
            } else {
              setNotice(arrived || null);
            }
            wsRef.current = next;
            setWs(next);
            scheduleSave();
            // 離散イベント (かけら/初訪問) はデバウンスを待たず即時にも保存する
            if ((gained || newlyVisited) && agent) void saveWorldState(agent, next);
          } else {
            // 町を出て フィールドに出たとき パワーが少なければ ひとこと (D-EARLY-003。ヒントだけ。きまりは変えない)。
            setNotice(cur.mapId && !res.mapId ? leavingTownPowerHint(powerRef?.current) : null);
            wsRef.current = next;
            setWs(next);
            scheduleSave();
          }
          // 遭遇: サーバーが封印済み (guard 作成・seed 非公開)。ワイプで覆ってからバトルへ。
          if (res.encounter) beginEncounter(res.encounter, battleRef, setBattle, setWipe, setNotice, onEncounterSync);
          // サーバーが遭遇を封印できなかった (戦いの記録の書き込みに失敗など)。移動は通っている (#998)。
          else if (res.encounterFailed) noticeEncounterFailed('サーバーが遭遇を封印できなかった', res, setNotice);
        },
      });
    },
    [queueRef, walkingRef, scheduleSave, agent, did, resetShopView, openDirectNpc, openInn, openShrine, openCasino, inputBlocked, wsRef, setWs, setScrollStep, moveBusyRef, tokenRef, flagsRef, materialsRef, guildExitBlockedRef, mapAcquisitionRef, waitForFreshDirectionRef, battleRef, setBattle, setWipe, setDoorFade, setNotice, setMapAcquisition, setNpcTalk, setShopOpen, heroClassRef, setParty, onEncounterSync, powerRef],
  );
  moveRef.current = move;
  return move;
}
