import { useCallback, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import type { Agent } from '@atproto/api';
import { townAt, type BattleState, type Command } from '@aozoraquest/core';
import { scenarioMessagesOf, serverTurn, WorldServerError, type ServerAward, type ServerOwnedPiece, type ServerParty, type ScenarioMessage } from '@/lib/world-server';
import { bumpJobXp } from '@/lib/use-job-xp';
import { questAfterBattle, type QuestState } from '@/lib/game-quest';
import type { BattlePhase } from '@/components/world-battle-controls';
import { useLatestRef } from '@/lib/use-latest-ref';
import type { WorldInventory } from '@/lib/use-world-inventory';
import { asBattleState, type Vitals } from '@/lib/world-view';
import { battleResultLines } from '@/lib/world-battle-result';
import type { AllyOrderInput } from '@/lib/battle-ally-orders';
import { useBattleResync } from '@/lib/use-battle-resync';

export interface WorldBattle {
  /** サーバー権威の戦闘 state (seed は含まれない = 先読み不可)。描画のみに使う。 */
  state: BattleState;
  /** 直前ターンの state。message の最後の行までは HP をこちらで見せる (#757)。 */
  prevState?: BattleState;
  busy: boolean;
  /** DQ 風の交互表示。message=メッセージ窓 / input=コマンド入力 / result=決着後の報酬メッセージ
   *  (別パネルを出さず同じ固定サイズのメッセージ窓に畳む = 枠が伸縮せず敵の位置も動かない) */
  phase: BattlePhase;
  /** サーバーが採番した戦闘 ID (ターン送信に必須)。 */
  battleId: string;
  /** 決着ターンでサーバーが確定した報酬 (result フェーズの表示に使う)。 */
  awarded?: ServerAward;
  /** result フェーズで出す報酬行 (経験値・素材など) */
  resultLines?: readonly string[];
  /** コマンド送信失敗 (503/409/通信断) をバトル画面内に表示する一行。notice は戦闘中は
   *  描画されない (戦闘オーバーレイの外) ので、fail-closed のエラーはここに出す。 */
  errorText?: string;
  /** 決着後の権威位置 (敗北は最後の街へ帰還)。決着タップでここへ移動する。 */
  resultPos?: { x: number; y: number };
  /** 決着後の位置に対応する新トークン。 */
  resultToken?: string;
  /** 決着後の権威在庫/HP (materials 一本化)。決着タップで表示を同期する。 */
  resultMaterials?: Record<string, number>;
  /** 貴重な装備が落ちた決着の持ち物 (D-RARE-GEAR-001)。 */
  resultPieces?: ServerOwnedPiece[];
  resultCarryHp?: number;
  resultCarryMp?: number;
  /** 決着後の仲間の HP/MP (権威 state の party)。決着タップで HUD の仲間の数字に合わせる (D-HUD-PARTY-001)。 */
  resultParty?: ServerParty;
  /** 負けた場面の段 (D-DEFEAT-001)。閉じるまで battle を残すので、歩く・メニューなどはできない。 */
  defeat?: DefeatStage;
}

/**
 * 負けた場面の段 (D-DEFEAT-001)。dark = 戦闘の画面が暗くなる → (暗いうちに場所を替える) →
 * light = 運ばれた先の地図が明るくなる → talk = 地図の窓で負けの説明。
 * 台本負けは運ばれないので dark → black (真っ暗なまま 1 行) → light で終わる。
 */
export type DefeatStage = 'dark' | 'black' | 'light' | 'talk';

export function useWorldBattle({ agent, setQuest, flagsRef, pendingNoticesRef, flushScenarioNotices, tokenRef, setWs, setNotice, scheduleSave, inventory, setServerPower, archetypeRef, didRef, onPieces, setParty }: {
  agent: Agent | null;
  setQuest: (next: (s: QuestState) => QuestState) => void;
  flagsRef: MutableRefObject<string[]>;
  pendingNoticesRef: MutableRefObject<ScenarioMessage[]>;
  flushScenarioNotices: () => void;
  tokenRef: MutableRefObject<string | undefined>;
  setWs: Dispatch<SetStateAction<Vitals | null>>;
  setNotice: (notice: string | null) => void;
  scheduleSave: () => void;
  inventory: WorldInventory;
  setServerPower: Dispatch<SetStateAction<number | null>>;
  archetypeRef: MutableRefObject<string | null>;
  didRef: MutableRefObject<string | null>;
  /** 決着で持ち物が変わった (貴重な装備のドロップ)。 */
  onPieces: (pieces: ServerOwnedPiece[]) => void;
  /** 決着・読み直しで 仲間の HP/MP を権威 state に合わせる (D-HUD-PARTY-001)。 */
  setParty: (party: ServerParty) => void;
}) {
  const { setHerbStock, setTonicStock, setFeatherStock, materialsRef, setMaterialsView, applyServerMaterials } = inventory;
  const [battle, setBattle] = useState<WorldBattle | null>(null);
  const battleRef = useLatestRef(battle);
  const resync = useBattleResync({ agent, battleRef, setBattle, setWs, setNotice, scheduleSave, setQuest, flagsRef, tokenRef, applyServerMaterials, setServerPower, didRef, setParty });

  // 戦闘コマンドも**毎回サーバーが解決する** (docs/21 §5)。クライアントは battleId + turn + command を送るだけ。
  // 決着ターンの報酬 (XP/ドロップ/素材ロス) はサーバーが権威 state に確定し、awarded として返す。
  // タップ送り (onMessageAdvance) で「〜のダメージ！」を読んでから結果へ進む (DQ 風)。
  const onBattleCommand = useCallback(
    (command: Command, skillIndex?: number, itemId?: string, targetIndex?: number, allies?: readonly AllyOrderInput[]) => {
      const b = battleRef.current;
      if (!b || b.busy || b.phase !== 'input') return;
      if (!agent) { setBattle({ ...b, errorText: 'サーバーに接続できず戦えない。' }); return; }
      const { errorText: _clear, ...bClean } = b; // 再送時は前回エラーを消す (exactOptional のため省略で落とす)
      const busy = { ...bClean, busy: true };
      battleRef.current = busy;
      setBattle(busy);
      void (async () => {
        try {
          const res = await serverTurn(agent, b.battleId, b.state.turn, command, skillIndex, itemId, targetIndex, allies);
          const acting = { ...bClean, prevState: b.state, state: asBattleState(res.state), phase: 'message' as BattlePhase, busy: false,
            ...(res.awarded ? { awarded: res.awarded } : {}),
            ...(res.position ? { resultPos: res.position } : {}),
            ...(res.token ? { resultToken: res.token } : {}),
            ...(res.materials ? { resultMaterials: res.materials, resultCarryHp: res.carryHp, resultCarryMp: res.carryMp } : {}),
            ...(res.pieces ? { resultPieces: res.pieces } : {}),
            ...(res.party ? { resultParty: res.party } : {}) };
          // シナリオ (#545) は決着でも進む (ジョブ Lv 条件はここでしか動かない)。
          // **拾わないと永久に失われる** — 発火済みのお知らせは二度と返らない。
          if (res.flags) flagsRef.current = res.flags;
          const messages = scenarioMessagesOf(res.scenarioMessages, res.scenarioNotices);
          if (messages.length) pendingNoticesRef.current = [...pendingNoticesRef.current, ...messages];
          // 討伐数 (#659) も決着の応答で同期する (メニューの進捗が戦闘前のまま残らない)。
          setQuest((s) => questAfterBattle(s, res.activeQuests, res.questsDone, res.battleWins));
          battleRef.current = acting;
          setBattle(acting);
        } catch (e) {
          // 失敗しても**クライアント側で報酬を付けない** (fail-closed。busy を戻して再送させる)。
          // エラーは戦闘オーバーレイ内に出す (notice は戦闘中は描画されない = 無言失敗になる)。
          const cur = battleRef.current;
          if (!cur) return;
          let errorText = '攻撃を送れなかった (通信エラー)。もう一度どうぞ。';
          if (e instanceof WorldServerError && e.status === 503) errorText = 'サーバーに記録できなかった (報酬なし)。電波のよい場所でもう一度どうぞ。';
          else if (e instanceof WorldServerError && e.status === 409) errorText = 'つづきから。'; // すぐ下で読み直す (#1006)
          else if (e instanceof WorldServerError && (e.code === 'timeout' || e.code === 'network')) errorText = 'サーバーが応答しない。電波のよい場所でもう一度どうぞ。';
          else console.warn('[world] serverTurn failed', e);
          const revert = { ...cur, busy: false, errorText };
          battleRef.current = revert;
          setBattle(revert);
          // 409 = サーバーの戦闘が先へ進んだ・終わった (裏に回っている間に答えを取りこぼした。#1006)。
          // 同じ番号で送り直しても通らないので、サーバーのいまの戦闘を読み直してそこから続ける。
          if (e instanceof WorldServerError && e.status === 409) {
            resync().catch((re: unknown) => {
              console.warn('[world] battle resync failed', re);
              const b2 = battleRef.current;
              if (b2 === revert) { const failed = { ...b2, errorText: 'サーバーが応答しない。電波のよい場所でもう一度どうぞ。' }; battleRef.current = failed; setBattle(failed); }
            });
          }
        }
      })();
    },
    [agent, setQuest, battleRef, flagsRef, pendingNoticesRef, resync],
  );

  const show = useCallback((b: WorldBattle) => { battleRef.current = b; setBattle(b); }, [battleRef]);
  /** 戦闘を閉じてマップへ戻る。 */
  const close = useCallback(() => {
    battleRef.current = null;
    setBattle(null);
    flushScenarioNotices();
  }, [battleRef, flushScenarioNotices]);

  /** 決着を画面の側 (位置・HP/MP・在庫・パワー・経験値) に写し、報酬や負けの説明の行を返す。1 つの決着で 1 回だけ呼ぶ。 */
  const settle = useCallback(
    (b: WorldBattle): string[] => {
      const next = b.state;
      // 決着: 報酬は**サーバーが権威 state に確定済み** (onBattleCommand の serverTurn が返した
      // awarded)。ここではクライアント表示を更新するだけ = 一切 XP/パワー/素材を書かない (改造不可)。
      const awarded = b.awarded ?? {};
      const drops = awarded.drops ?? [];
      const lost = awarded.materialsLost ?? [];
      // 決着後の権威位置 (敗北は最後の街へ帰還) に移動し、対応トークンで同期する。
      const resultPos = b.resultPos;
      if (b.resultToken) tokenRef.current = b.resultToken;
      // HP/MP + 在庫はサーバー権威 (turn 結果)。carry は undefined=満タン → null。敗北は最後の街へ帰還。
      // 台本負け (scripted) は街へ運ばれない。その場で HP/MP 1 のまま続く。
      const scripted = next.story?.scripted === true;
      if (next.outcome === 'lose' && !scripted) {
        // 帰還先はフィールドの街。内部マップで負けたときは mapId も外す (残すと街の座標を内部マップとして描く。D-DEVPLAY-BUGS-004 M-R8)。
        setWs((s) => {
          if (!s) return s;
          const { mapId, ...rest } = s;
          return { ...rest, hp: b.resultCarryHp ?? null, mp: b.resultCarryMp ?? null, ...(resultPos ? { x: resultPos.x, y: resultPos.y, lastTown: resultPos } : mapId ? { mapId } : {}) };
        });
        setNotice(null); // どこへ運ばれたかは、このあと窓で言う
      } else {
        setWs((s) => (s ? { ...s, hp: b.resultCarryHp ?? null, mp: b.resultCarryMp ?? null, ...(resultPos ? { x: resultPos.x, y: resultPos.y } : {}) } : s));
      }
      scheduleSave();
      if (b.resultPieces) onPieces(b.resultPieces);
      if (b.resultParty) setParty(b.resultParty);
      // 在庫表示をサーバー権威 (turn 結果の materials) で同期。取得できなければ従来のミラーで best-effort。
      if (b.resultMaterials) {
        const m = b.resultMaterials;
        setHerbStock(m['herb'] ?? 0);
        setTonicStock(m['sky-dew'] ?? 0);
        setFeatherStock(m['sky-feather'] ?? 0);
        materialsRef.current = { ...m };
      } else {
        const countOf = (arr: readonly string[], id: string) => arr.filter((x) => x === id).length;
        setHerbStock((n) => Math.max(0, n - countOf(lost, 'herb')) + countOf(drops, 'herb'));
        setTonicStock((n) => Math.max(0, n - countOf(lost, 'sky-dew')) + countOf(drops, 'sky-dew'));
        setFeatherStock((n) => Math.max(0, n - countOf(lost, 'sky-feather')) + countOf(drops, 'sky-feather'));
        const m = { ...materialsRef.current };
        for (const d of drops) m[d] = (m[d] ?? 0) + 1;
        for (const id of lost) { const left = Math.max(0, (m[id] ?? 0) - 1); if (left > 0) m[id] = left; else delete m[id]; }
        materialsRef.current = m;
      }
      // 表示用も一緒に更新する (#638 レビュー ★★★)。ref だけ進めると、店を
      // 「開くとき」に取り直す経路を通らない導線 (扉を踏んで自動で開く) で
      // 戦闘のドロップが在庫に出ず、作れるはずの物が作れなく見える。
      setMaterialsView({ ...materialsRef.current });
      if (awarded.powerSpent) setServerPower((p) => (p === null ? p : Math.max(0, p - awarded.powerSpent!)));
      if (awarded.unrewarded) setServerPower(0);
      if (awarded.xp && awarded.xp > 0) {
        // 権威 state の jobXp に加算されたぶんを共有キャッシュにも反映 (再取得の往復を省く)。
        // **archetype / did は ref から読む。** この callback は deps が狭く、直接参照すると
        // 診断ロード前に固まったクロージャが null を掴んで加算が黙って消える
        // (同じ形のバグを #529 で踏んでいる)。
        const arch = archetypeRef.current;
        if (arch && didRef.current) bumpJobXp(didRef.current, arch, awarded.xp);
      }
      const loseTown = next.outcome === 'lose' && !scripted && b.resultPos ? townAt(b.resultPos.x, b.resultPos.y) : null;
      return battleResultLines(awarded, next.outcome, loseTown?.name ?? null, scripted);
    },
    [scheduleSave, archetypeRef, didRef, materialsRef, setFeatherStock, setHerbStock, setMaterialsView, setNotice, setServerPower, setTonicStock, setWs, tokenRef, onPieces, setParty],
  );

  // メッセージ窓のタップ送り。開幕/継戦は入力へ、決着は確定処理してリザルトへ。
  const onMessageAdvance = useCallback(
    async () => {
      const b = battleRef.current;
      if (!b || b.busy || b.defeat) return; // 負けた場面は onDefeatStep が進める
      // result フェーズ (決着後の報酬メッセージ) はタップでマップへ戻る
      if (b.phase === 'result') {
        close();
        return;
      }
      // agent/did は決着の確定処理 (レコード/XP) だけに要るので、ここでは要求しない。
      // 継戦のタップ送りまで塞ぐと、稀にセッションが切れた時にメッセージが送れず詰む。
      if (b.phase !== 'message') return;
      const next = b.state;
      // 開幕メッセージ (turn 0 = 開幕専用。resolveTurn は turn を必ず +1 するので決着は
      // 常に turn>=1) と継戦は入力フェーズへ戻すだけ
      if (next.turn === 0 || next.outcome === 'ongoing') {
        const back = { ...b, phase: 'input' as BattlePhase };
        battleRef.current = back;
        setBattle(back);
        return;
      }
      // 負け: 敵が見えているうちは説明を出さない。暗くなりきってから settle する (D-DEFEAT-001)。
      if (next.outcome === 'lose') { show({ ...b, defeat: 'dark' }); return; }
      const resultLines = settle(b);
      if (resultLines.length === 0) close();
      else show({ ...b, state: next, busy: false, phase: 'result' as BattlePhase, resultLines });
    },
    [battleRef, close, show, settle],
  );

  /** 負けた場面を 1 段進める (D-DEFEAT-001)。from がいまの段でなければ何もしない (タイマーの二重で進めない)。 */
  const onDefeatStep = useCallback((from: DefeatStage) => {
    const b = battleRef.current;
    if (!b || b.defeat !== from) return;
    const scripted = b.state.story?.scripted === true;
    if (from === 'dark') show({ ...b, phase: 'result', resultLines: settle(b), defeat: scripted ? 'black' : 'light' });
    else if (from === 'black') show({ ...b, defeat: 'light' });
    else if (from === 'light' && !scripted) show({ ...b, defeat: 'talk' });
    else close();
  }, [battleRef, close, settle, show]);

  return { battle, setBattle, battleRef, onBattleCommand, onMessageAdvance, onDefeatStep };
}
