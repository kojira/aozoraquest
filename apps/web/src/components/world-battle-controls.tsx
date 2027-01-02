import { type CSSProperties, type MutableRefObject, type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { BattleState, Combatant, Command, TransformStage } from '@aozoraquest/core';
import { ITEMS, MONSTERS_BY_ID, SKILLS, effectTarget, isPureHealSkill, itemTargetsDownAlly, itemTargetsOneAlly, skillMpCostOf, skillTargetsDownAlly, skillTargetsOneAlly, withCharacterNames } from '@aozoraquest/core';
import { MonsterSvg } from './monster-svg';
import { HpBar, TypedLines } from './battle-view';
import { OVERLAY_Z } from './world-hud';
import { battleHpOf, battleLineHps, battleMessageLines, splitBattleLine } from '@/lib/battle-message-lines';
import { BattleItemRows, hasAnyBattleItem } from './battle-item-menu';
import { BattleEnemyRow } from './battle-enemy-row';
import { BattleAllyRow } from './battle-ally-row';
import { SkillFxLayer } from './skill-fx-layer';
import { battleLineFx } from '@/lib/battle-fx/line-fx';
import { BattleTargetPicker, downedAllies, livingAllies, needsAllyTarget, needsTarget } from './battle-target-picker';
import { soundPlayer } from '@/lib/sound/sound-player';
import { isBossFoe } from '@/lib/world-view';
import { battleLineSe } from '@/lib/sound/battle-line-se';
import type { SeId } from '@/lib/sound/se';

/** 単体の敵をねらうとくぎか (群れのとき、ねらう相手を選ばせる。D-PARTY-001)。 */
const skillTargetsOneEnemy = (kind: string) => !!SKILLS[kind]?.effects.some((e) => effectTarget(e) === 'oneEnemy');
/** 単体の敵をねらうどうぐか (D-ITEM-001 §5)。味方 1 人のどうぐは itemTargetsOneAlly (D-PARTY-003)。 */
const itemTargetsOneEnemy = (id: string) => !!ITEMS[id]?.battle?.effects.some((e) => effectTarget(e) === 'oneEnemy');
const hpFull = (c: Combatant) => c.hp >= c.maxHp;
const mpFull = (c: Combatant) => c.mp >= c.maxMp;

/**
 * あおぞらワールドの戦闘 UI (DQ 風の配置)。
 *  - フィールドに敵スプライト (名前・数は右ペイン、体力は見抜ける職業のみ)。
 *  - input: 下段の左にコマンド。右の窓は「とくぎ」「どうぐ」・相手選びのときだけ開く (D-SKILLMENU-001)。
 *  - message/result: コマンドを消して全幅メッセージ窓 (タップ送り)。message は 1 タップ 1 行
 *    (DQ1〜3 風に 4 行窓へ積み、古い行は上へ流す)。画面のどこをタップしても送れる (#757)。
 * **下段は常に同じ固定高さ (4 行)** にして、フェーズが変わってもフィールドの敵の
 * 位置がずれない / メッセージ枠が伸縮しない (認知負荷を下げる)。
 * DQ の作法どおりメッセージ枠は 4 行分。
 */
export type BattlePhase = 'message' | 'input' | 'result';

/** message/result の戦闘オーバーレイの z。会話の送り面 (900) と同じ層で footer (10) や PC の
 *  左レール (30) より上。中の全画面送り面 (zIndex:-1) はこの層の背景より上・窓より下になる。
 *  input は従来の OVERLAY_Z のまま (コマンド操作の層を変えない)。上枠 HUD はこの +1 に置く。 */
export function battleOverlayZ(phase: BattlePhase): number {
  return phase === 'input' ? OVERLAY_Z : 900;
}
/** message の窓に積む最大行数 (DQ 風 4 行窓)。 */
const WINDOW_LINES = 4;

/** 下段 (コマンド窓 / メッセージ窓) の固定高さ = メッセージ 4 行 + 余白。全フェーズ共通。
 *  コマンド 2 列 3 行のタップ target を確保するため少し高めに (実機の誤タップ対策)。 */
const BOTTOM_H = '7.8em';
const WINDOW: React.CSSProperties = {
  border: '2px solid rgba(255,255,255,0.55)',
  borderRadius: 4,
  background: 'rgba(16,18,26,0.85)',
};
const TEXT_SHADOW = '0 1px 2px rgba(0,0,0,0.9)';

export function WorldBattleControls({
  state,
  phase,
  busy,
  showEnemyVitals,
  resultLines,
  onCommand,
  onAdvance,
  prevState,
  power,
  allyOrder,
  onTransformStage,
}: {
  state: BattleState;
  phase: BattlePhase;
  /** 支払い等の処理中はメッセージ送りを止める (二重確定防止) */
  busy: boolean;
  showEnemyVitals: boolean;
  /** result フェーズで出す報酬行 (経験値・素材など)。message/input では未使用。 */
  resultLines: readonly string[];
  /** itemId は command==='item' のときの戦闘用どうぐ (D-ITEM-001)。targetIndex は群れでねらう敵
   *  (生きている敵の中で何番目か。D-PARTY-001)。 */
  onCommand: (c: Command, skillIndex?: number, itemId?: string, targetIndex?: number) => void;
  onAdvance: () => void;
  /** 直前ターンの state。message の最後の行までは 体力と味方の MP をこちらで見せる (#757)。 */
  prevState?: BattleState | undefined;
  /** 表示中の行の変身の段 (D-FINALE-FORM-001)。曲を合わせるために知らせる。 */
  onTransformStage?: ((stage: TransformStage | null) => void) | undefined;
  /** あおぞらパワーの残り。決着の画面 (result) でだけ出す (戦闘中は上枠 HUD を出さないので。D-BATTLE-HUD-001)。 */
  power?: number | null | undefined;
  /** めいれい の入力 (D-PARTY-004)。heading は「ミオ は どうする？（2/3）」。仲間の番は にげる の代わりに もどる・おまかせ。 */
  allyOrder?: { heading: string; allyTurn: boolean; onBack: () => void; onAuto: () => void } | undefined;
}) {
  /** 右に開いている一覧。null なら右の窓は出さない (D-SKILLMENU-001)。相手を選ぶ間も覚えておき、「もどる」で一覧へ戻る。 */
  const [menu, setMenu] = useState<'skill' | 'item' | null>(null);
  const itemMenu = menu === 'item';
  /** ねらう相手を選んでいるコマンド (群れのときだけ。D-PARTY-001)。ally は味方を選ぶ (回復。D-PARTY-003)。 */
  type Picking = ({ command: 'attack' } | { command: 'skill'; skillIndex: number } | { command: 'item'; itemId: string } | { command: 'herb' | 'tonic' }) & { ally?: boolean; down?: boolean };
  const [picking, setPicking] = useState<Picking | null>(null);
  const closeMenus = () => { setMenu(null); setPicking(null); };
  /** 1 手を決めたら閉じる (めいれいでは input のまま次の人へ移るので、ここで閉じないと開いたままになる)。 */
  const send: typeof onCommand = (...args) => { closeMenus(); onCommand(...args); };
  /** 同じ一覧をもう一度押すと閉じる。相手を選んでいる途中なら一覧へ戻る。 */
  const toggleMenu = (m: 'skill' | 'item') => { setPicking(null); setMenu(menu === m && !picking ? null : m); };
  // 入力フェーズを離れたら (メッセージ送り/リザルト) 一覧を閉じておく。
  // 描画上は input のときだけ出るが、state が開きっぱなしだと次の入力で一瞬開いて見えうる (レビュー ★★)。
  useEffect(() => {
    if (phase !== 'input') closeMenus();
  }, [phase]);
  const attack = () => {
    if (!needsTarget(state)) return send('attack');
    setMenu(null);
    setPicking({ command: 'attack' });
  };
  const allyPick = needsAllyTarget(state);
  const chooseSkill = (i: number, kind: string) => {
    if (skillTargetsDownAlly(kind)) setPicking({ command: 'skill', skillIndex: i, down: true }); // 生き返らせる相手は倒れた人から (D-REVIVE-001)
    else if (allyPick && skillTargetsOneAlly(kind)) setPicking({ command: 'skill', skillIndex: i, ally: true });
    else if (needsTarget(state) && skillTargetsOneEnemy(kind)) setPicking({ command: 'skill', skillIndex: i });
    else send('skill', i);
  };
  const pick = (targetIndex: number) => {
    const p = picking;
    if (p?.command === 'attack') send('attack', undefined, undefined, targetIndex);
    else if (p?.command === 'item') send('item', undefined, p.itemId, targetIndex);
    else if (p?.command === 'skill') send('skill', p.skillIndex, undefined, targetIndex);
    else if (p) send(p.command, undefined, undefined, targetIndex);
  };
  const useItem = (id: string) => {
    if (itemTargetsDownAlly(id)) setPicking({ command: 'item', itemId: id, down: true });
    else if (allyPick && itemTargetsOneAlly(id)) setPicking({ command: 'item', itemId: id, ally: true });
    else if (needsTarget(state) && itemTargetsOneEnemy(id)) setPicking({ command: 'item', itemId: id });
    else send('item', undefined, id);
  };
  // やくそう・しずく: 仲間がいれば相手を選ぶ (D-PARTY-003)。みんな満タンなら押せない。
  const pickVital = (command: 'herb' | 'tonic') => {
    if (allyPick) setPicking({ command, ally: true });
    else send(command);
  };
  const allHpFull = livingAllies(state).every(hpFull);
  const allMpFull = livingAllies(state).every(mpFull);
  const anyDown = downedAllies(state).length > 0;
  // デプロイ跨ぎの旧 sealed state は playerSkills が無いことがある → 署名スキル 1 個にフォールバック。
  const skills = state.playerSkills ?? [state.playerSkill];
  // 左のコマンドの行数。「とくぎ」は持っていないとき (見習い)、「にげる」は逃げられない戦いで出さない。
  const lastCommand = !!allyOrder?.allyTurn || state.story?.canFlee !== false;
  const commandRows = Math.max(4, 3 + (skills.length > 0 ? 1 : 0) + (lastCommand ? 1 : 0));
  const monsterDef = MONSTERS_BY_ID[state.monsterId];
  const messageLines =
    phase === 'result'
      ? resultLines
      : state.turn === 0
        ? [`${state.monster.name}があらわれた！　${withCharacterNames(monsterDef?.intro ?? '')}`]
        : battleMessageLines(state.lastEvents.map((e) => e.text));
  // message は 1 タップ 1 行。段 (phase+turn) が変わったら先頭から (古い段の index は捨てる)。
  const stepKey = `${phase}-${state.turn}`;
  const [step, setStep] = useState({ key: stepKey, index: 0 });
  const lineIndex = phase === 'message' && step.key === stepKey ? step.index : 0;
  const lastLine = phase !== 'message' || lineIndex >= messageLines.length - 1;
  // 表示中の行を打ち終えたか。空行だけなら最初から送れる (TypedLines の onDone が来ず詰むため)。
  const typingKey = `${stepKey}:${lineIndex}`;
  const [typedKey, setTypedKey] = useState<string | null>(null);
  const typed = typedKey === typingKey || !messageLines.join('').trim();
  const skipRef = useRef<(() => void) | null>(null);
  // 行ごとの HP (#764): ダメージの行で その時点の HP に変える。直前の行より減っていれば揺らす。
  const finalHp = battleHpOf(state);
  const lineHps = phase === 'message' && state.turn > 0 ? battleLineHps(state.lastEvents, prevState ? battleHpOf(prevState) : finalHp, finalHp) : [];
  const lineHp = lineHps[lineIndex] ?? finalHp;
  const prevLineHp = lineIndex > 0 ? lineHps[lineIndex - 1] : prevState && lineHps.length > 0 ? battleHpOf(prevState) : undefined;
  const enemyHit = lineHp.monsters.map((hp, i) => !!prevLineHp && hp < (prevLineHp.monsters[i] ?? hp));
  const monsterHit = enemyHit.some(Boolean);
  // 敵が次の姿になる行 (D-FINALE-LENGTH-001) までは、前の姿を見せる。
  const turnsAt = phase === 'message' ? state.lastEvents.flatMap((e) => splitBattleLine(e.text).map((_, i) => !!e.nextPhase && i === 0)).indexOf(true) : -1;
  const transforming = turnsAt >= 0 && lineIndex === turnsAt; // 変身の行 (D-FINALE-FORM-001)
  const stages = phase === 'message' ? state.lastEvents.flatMap((e) => splitBattleLine(e.text).map(() => e.transform ?? null)) : [];
  const stage = stages[lineIndex] ?? null;
  const sceneFrom = stages.findIndex((s) => s !== null); // 変身の場面は、前の行を消して新しく始める
  const pageFrom = sceneFrom >= 0 && lineIndex >= sceneFrom ? sceneFrom : 0;
  useEffect(() => { onTransformStage?.(stage); }, [stage, onTransformStage]);
  const changing = useChanging(transforming ? typingKey : null);
  const foeState = prevState && lineIndex < turnsAt ? { ...state, monster: prevState.monster, monsterId: prevState.monsterId } : state;
  const bigFoe = (state.enemies?.length ?? 1) <= 1 && isBigFoe(foeState.monsterId);
  const artCenter = useRef<number | null>(null); // 前の姿の絵の中心 (変身の絵をそこから動かす)
  const foeArt: FoeArtProps = {
    monsterId: foeState.monsterId, turn: state.turn, stage: transforming ? 'change' : stage, from: transforming ? prevState?.monsterId : undefined, center: artCenter,
    hitKey: monsterHit ? `${state.turn}:${lineIndex}` : undefined, defeated: phase === 'result' && state.outcome === 'win',
  };
  // 味方の段 (1 人戦は主人公だけ)。主人公の HP/MP はここだけに出す (上枠 HUD は戦闘中は出さない。D-BATTLE-HUD-001)。
  const allyHps = lineHp.allies ?? [lineHp.player];
  const prevAllyHps = prevLineHp ? prevLineHp.allies ?? [prevLineHp.player] : undefined;
  const allyHitKeys = allyHps.map((hp, i) => (prevAllyHps && hp < (prevAllyHps[i] ?? hp) ? `${state.turn}:${lineIndex}` : undefined));
  const lineFx = phase === 'message' && state.turn > 0 ? battleLineFx(state.lastEvents)[lineIndex] ?? null : null;
  // 行が出たときの効果音 (D-SOUND-001 §4): 味方の攻撃は hit、敵からは damage、会心・じゅもん・回復・たおした。
  const shownLine = phase === 'message' ? messageLines[lineIndex] ?? '' : '';
  const shownActor = phase === 'message' && state.turn > 0 ? state.lastEvents.flatMap((e) => splitBattleLine(e.text).map(() => e.actor))[lineIndex] : undefined;
  useEffect(() => {
    const se = transforming ? 'transform' : battleLineSe(shownLine, shownActor);
    if (se) soundPlayer.playSe(se);
  }, [typingKey, shownLine]); // eslint-disable-line react-hooks/exhaustive-deps -- 行が変わったときだけ
  /** 送り (窓・全画面送り面の共通): タイプ中→全文 / 次の行あり→1 行出す / 最後→onAdvance。 */
  const advance = () => {
    if (busy || changing) return; // 処理中と、姿が変わりきるまでは送らない
    if (!typed) skipRef.current?.();
    else if (!lastLine) setStep({ key: stepKey, index: lineIndex + 1 });
    else onAdvance();
  };
  // 右の窓 (とくぎ・どうぐ・相手を選ぶ) は中身に合わせて上へ伸びる (D-PARTY-005)。伸ばせるのはフィールドの上端まで。
  const fieldRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const windowRoom = useWindowRoom(fieldRef, bottomRef);
  const windowRef = useRef<HTMLDivElement>(null);
  const compact = useCompactRows(windowRef, windowRoom, `${picking ? JSON.stringify(picking) : ''}|${menu}|${skills.length}`);
  return (
    <>
      {/* 全画面の送り面 (会話の送り面と同じ作法)。fixed なので地図・黒い領域・footer まで覆う。
          zIndex:-1 で、この戦闘オーバーレイ (battleOverlayZ) の背景より上・窓より下に入る。
          input では出さない = コマンドは従来どおり押せる。 */}
      {phase !== 'input' && (
        <div data-battle-advance aria-hidden onClick={advance} style={{ position: 'fixed', inset: 0, zIndex: -1, cursor: 'pointer', WebkitTapHighlightColor: 'transparent' }} />
      )}
      {stage && stage !== 'done' && <div aria-hidden className="foe-scene-dark" />}
      {/* 大きい敵: メッセージの窓に関係なく、戦闘の画面の真ん中 (D-FINALE-FB-001)。窓と味方の欄の下に敷く。 */}
      {bigFoe && (
        <div data-foe-center style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
          <FoeArt {...foeArt} />
          {transforming && <div data-foe-transform aria-hidden className="foe-transform-flash" />}
        </div>
      )}
      {/* フィールド: 敵スプライト (+ 見抜ける職業のみ体力)。下段が固定高さなので
          ここ (flex:1) の高さも一定 = 敵の位置がフェーズで動かない。 */}
      {/* 表示専用。message/result ではタップを背面の送り面へ通す。 */}
      <div ref={fieldRef} data-battle-field style={{ position: 'relative', zIndex: 1, flex: '1 1 auto', minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column', justifyContent: 'center', pointerEvents: phase === 'input' ? 'auto' : 'none' }}>
        <BattleAllyRow clear={bigFoe} state={state} hps={allyHps} hitKeys={allyHitKeys} mpState={phase === 'message' && !lastLine && prevState ? prevState : state} />
        {(state.enemies?.length ?? 1) > 1 ? (
          <BattleEnemyRow state={state} hps={lineHp.monsters} hitKeys={enemyHit.map((hit) => (hit ? `${state.turn}:${lineIndex}` : undefined))} showEnemyVitals={showEnemyVitals} />
        ) : (
          <BattleFieldEnemy state={foeState} monsterHp={lineHp.monsters[0] ?? foeState.monster.hp} showEnemyVitals={showEnemyVitals} defeated={foeArt.defeated} art={bigFoe ? null : <FoeArt {...foeArt} />} />
        )}
        {transforming && !bigFoe && <div data-foe-transform aria-hidden className="foe-transform-flash" />}
        {/* 決着の画面: 戦ったあとのパワーの残り (フィールドの上枠の P と同じ見せ方)。敵の位置を動かさないよう枠の右下に重ねる。 */}
        {phase === 'result' && power !== null && power !== undefined && (
          <div data-hud-power style={{ position: 'absolute', right: '0.3em', bottom: '0.2em', fontSize: '0.8em', color: '#fff', textShadow: TEXT_SHADOW }}>
            <span style={{ fontWeight: 700, color: '#f5c542' }}>P</span> <span style={{ fontFamily: 'ui-monospace, monospace', color: power < 1 ? '#e8566a' : '#fff' }}>{Math.max(0, power).toLocaleString()}</span>
          </div>
        )}
      </div>

      {/* 左のコマンドが 1 行ぶん上へ伸びたら、見出しもその上へずらす (top なので敵の位置は動かない)。 */}
      {phase === 'input' && allyOrder && (
        <div data-ally-order-heading style={{ position: 'relative', top: `calc(${BOTTOM_H} * ${(4 - commandRows) / 4} / 0.85)`, zIndex: 1, flex: '0 0 auto', fontSize: '0.85em', color: '#fff', textShadow: TEXT_SHADOW, padding: '0 0.2em 0.2em' }}>{allyOrder.heading}</div>
      )}
      <SkillFxLayer fx={lineFx} lineKey={typingKey} />
      {/* 下段: 常に BOTTOM_H の固定高さ */}
      <div ref={bottomRef} style={{ position: 'relative', zIndex: 1, flex: `0 0 ${BOTTOM_H}`, height: BOTTOM_H }}>
        {phase === 'input' ? (
          // **`gridTemplateRows` を明示する。** 省くと暗黙行が中身に合わせて伸び、グリッドが BOTTOM_H を
          // 突き抜ける。はみ出しは戦闘オーバーレイの overflow:hidden に切られて**左の「にげる」「どうぐ」が
          // 描画も当たり判定も消える** = 回復も逃げもできない詰みになる (レビュー ★★★ 2026-07-27)。
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gridTemplateRows: 'minmax(0, 1fr)', gap: '0.4em', height: '100%' }}>
            {/* 左: 基本コマンド。行は枠なしの文字だけ (相手を選ぶ窓と同じ。D-PARTY-005)。開いているコマンドは ▸ を出したまま。
                4 行が下段の高さ。5 行のときは行を縮めず、窓を 1 行ぶん上へ伸ばす (押しやすさを落とさない)。 */}
            <div style={{ position: 'relative', minHeight: 0 }}>
            <div data-battle-commands style={{ ...WINDOW, position: 'absolute', left: 0, right: 0, bottom: 0, height: `calc(100% * ${commandRows / 4})`, boxSizing: 'border-box', padding: '0.2em 0.3em', display: 'grid', gridTemplateRows: `repeat(${commandRows}, 1fr)`, rowGap: '0.1em' }}>
              <DqRow plain label="たたかう" onClick={attack} disabled={busy} cursor={picking?.command === 'attack'} />
              {/* とくぎ: 押したときだけ右に一覧を開く。もう一度押すと閉じる (D-SKILLMENU-001)。 */}
              {skills.length > 0 && <DqRow plain label="とくぎ" onClick={() => toggleMenu('skill')} disabled={busy} cursor={menu === 'skill'} expanded={menu === 'skill'} />}
              <DqRow plain label="ぼうぎょ" onClick={() => send('guard')} disabled={busy || !!picking} />
              {/* どうぐ: 再タップで閉じる (DQ の戻る慣習)。 */}
              <DqRow plain label="どうぐ" onClick={() => toggleMenu('item')} disabled={busy || !hasAnyBattleItem(state)} cursor={itemMenu} expanded={itemMenu} />
              {/* 逃げられないストーリー戦 (canFlee: false) では出さない (D-STORY-009。サーバーも受け付けない)。 */}
              {allyOrder?.allyTurn ? (
                // めいれい の仲間の番: にげる は主人公だけ。代わりに 前の人へ／この人から後ろは おまかせ (D-PARTY-004 §2)。
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.2em', minHeight: 0 }}>
                  <DqRow plain label="もどる" se="cancel" onClick={() => { closeMenus(); allyOrder.onBack(); }} disabled={busy} />
                  <DqRow plain label="おまかせ" onClick={() => { closeMenus(); allyOrder.onAuto(); }} disabled={busy} />
                </div>
              ) : state.story?.canFlee !== false && <DqRow plain label="にげる" onClick={() => send('flee')} disabled={busy} />}
            </div>
            </div>
            {/* 右: 「とくぎ」「どうぐ」を押したときと、相手を選ぶときだけ出す (D-SKILLMENU-001。敵の絵を隠さない)。 */}
            {/* 窓は中身に合わせて**上へ伸びる** (D-PARTY-005。下段の高さは変えず、フィールドの上にかぶさる。
                オーナー決定: 下が隠れてもよいのでスクロールさせない)。セルの下端につけて、少なくともセルの高さ。
                フィールドの上端 (windowRoom) より高くなるときだけ、窓の中をスクロールする。
                セルの minHeight:0 は上の gridTemplateRows と対 (セルが伸びて左のコマンドを押し出さない)。 */}
            <div style={{ position: 'relative', minHeight: 0 }}>
            {(menu || picking) && <div ref={windowRef} data-battle-window className={compact ? 'dq-window-compact' : undefined} style={{ ...WINDOW, background: 'rgb(16,18,26)', position: 'absolute', left: 0, right: 0, bottom: 0, minHeight: '100%', boxSizing: 'border-box', zIndex: 1,
              ...(windowRoom ? { maxHeight: windowRoom } : {}), overflowY: 'auto', padding: '0.2em 0.4em', display: 'flex', flexDirection: 'column', rowGap: '0.1em' }}>
              {picking ? (
                <BattleTargetPicker
                  state={state} busy={busy} Row={DqRow} onPick={pick} onCancel={() => setPicking(null)}
                  {...(picking.down ? { side: 'down' as const } : picking.ally ? { side: 'ally' as const, ...(picking.command === 'tonic' ? { full: mpFull } : picking.command === 'herb' || (picking.command === 'skill' && isPureHealSkill(skills[picking.skillIndex]?.kind ?? '')) ? { full: hpFull } : {}) } : {})}
                />
              ) : itemMenu ? (
                <>
                  <DqRow fill={false} label={`やくそう ×${state.herbs}`} onClick={() => pickVital('herb')} disabled={busy || state.herbs <= 0 || allHpFull} />
                  <DqRow fill={false} label={`そらのしずく ×${state.tonics}`} onClick={() => pickVital('tonic')} disabled={busy || state.tonics <= 0 || allMpFull} />
                  <BattleItemRows state={state} busy={busy} Row={DqRow} onUse={useItem} />
                  <DqRow fill={false} label="もどる" se="cancel" onClick={closeMenus} disabled={busy} />
                </>
              ) : (
                // **MP コストは行に出さない。** skillMpCostOf は全とくぎ共通の単一値なので
                // 全行に同じ「(MP4)」が並ぶだけで情報が増えず、320px 幅では 6〜7 文字の
                // 技名を 2 行に折り返させて行高を 1.67 倍にしていた (レビュー実測)。
                // MP は HUD にあり、足りなければ行が無効化されるので伝わる。
                skills.map((sk, i) => (
                  <DqRow
                    key={`${sk.name}-${i}`}
                    fill={false}
                    label={sk.name}
                    onClick={() => chooseSkill(i, sk.kind)}
                    // 純回復技は満タンなら無意味 → 無効化 (キット技も効果ベースで判定)。味方にも使えるとくぎは みんな満タンのときだけ。
                    disabled={busy || state.player.mp < skillMpCostOf(state.player, sk.kind) || (skillTargetsDownAlly(sk.kind) && !anyDown) || (isPureHealSkill(sk.kind) && (skillTargetsOneAlly(sk.kind) || SKILLS[sk.kind]?.effects.some((e) => effectTarget(e) === 'allAllies') ? allHpFull : hpFull(state.player)))}
                  />
                ))
              )}
            </div>}
            </div>
          </div>
        ) : (
          // message / result: 全幅メッセージ窓 (固定 4 行高さ = 下段と同じ)
          <DqMessageWindow
            lines={phase === 'message' ? messageLines.slice(Math.max(pageFrom, lineIndex + 1 - WINDOW_LINES), lineIndex + 1) : messageLines}
            typingKey={typingKey}
            onTyped={() => setTypedKey(typingKey)}
            skipRef={skipRef}
            onAdvance={advance}
          />
        )}
      </div>
    </>
  );
}

/** 敵の絵の大きさ (px)。 */
const ENEMY_ART = 84;
const enemyArtSize = (id: string) => ENEMY_ART * (MONSTERS_BY_ID[id]?.artScale ?? 1);
/** 大きい敵か (artScale)。画面の真ん中に出し、味方の欄の地を透かして数字を絵の上に出す。 */
const isBigFoe = (id: string) => enemyArtSize(id) > ENEMY_ART * 1.2;
/** 姿が変わりきるまでの時間 (window-nav-effects.css の foe-transform-* と同じ)。 */
const TRANSFORM_MS = 3200;

/** 姿が変わっているあいだ true (key は変身の行。null なら変身していない)。動きを減らす設定では待たない。 */
function useChanging(key: string | null): boolean {
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    if (key === null) return;
    const still = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const t = setTimeout(() => setDone(key), still ? 0 : TRANSFORM_MS);
    return () => clearTimeout(t);
  }, [key]);
  return key !== null && done !== key;
}

interface FoeArtProps {
  monsterId: string;
  turn: number;
  /** 表示中の行で 敵が 被弾したら その行の key (行ごとに 揺れを 出し直す)。 */
  hitKey: string | undefined;
  defeated: boolean;
  /** 変身の段。rise は前ぶれ (ふるえて光る)、change は from の絵からゆっくり変わる。 */
  stage: TransformStage | null;
  from: string | undefined;
  /** 直前に出していた絵の中心の y。change では、前の姿をそこから今の場所へ動かす (位置が飛ばない)。 */
  center: MutableRefObject<number | null>;
}

/** 敵の絵。 */
function FoeArt({ monsterId, turn, hitKey, defeated, stage, from, center }: FoeArtProps) {
  const monsterDef = MONSTERS_BY_ID[monsterId];
  const fromDef = from ? MONSTERS_BY_ID[from] : undefined;
  const artSize = enemyArtSize(monsterId);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const y = r.top + r.height / 2;
    if (stage === 'change' && center.current !== null) el.style.setProperty('--from-y', `${Math.round(center.current - y)}px`);
    else center.current = y;
  });
  return (
    <div
      ref={ref}
      key={hitKey ?? turn}
      style={{ display: 'inline-block', position: 'relative', opacity: defeated ? 0.35 : 1, transform: defeated ? 'rotate(180deg)' : 'none', transition: 'opacity 300ms ease' }}
      data-foe-art className={stage === 'rise' ? 'foe-omen' : stage === 'change' ? 'foe-transform' : !defeated && hitKey ? 'trial-hit' : ''}
    >
      {fromDef && (
        <div data-foe-from aria-hidden className="foe-transform-from" style={{ '--grow': artSize / enemyArtSize(fromDef.id) } as CSSProperties}>
          <MonsterSvg species={fromDef.species} tint={fromDef.tint} size={enemyArtSize(fromDef.id)} monsterId={fromDef.id} />
        </div>
      )}
      <div className={stage === 'change' ? 'foe-transform-to' : undefined} style={{ '--shrink': ENEMY_ART / artSize } as CSSProperties}>
        <MonsterSvg species={monsterDef?.species ?? ''} tint={monsterDef?.tint} size={artSize} monsterId={monsterId} />
      </div>
    </div>
  );
}

/** フィールドの敵: 絵と名前 + 見抜ける職業のみ体力。大きい敵は絵を画面の真ん中に別に出すので art は null (名前は窓のすぐ上)。 */
function BattleFieldEnemy({ state, monsterHp, showEnemyVitals, defeated, art }: {
  state: BattleState;
  /** 表示中の行の 敵の体力 (ダメージの行で その時点の値。#764)。 */
  monsterHp: number;
  showEnemyVitals: boolean;
  defeated: boolean;
  art: ReactNode;
}) {
  const monsterDef = MONSTERS_BY_ID[state.monsterId];
  const boss = isBossFoe(state.monsterId);
  return (
    <div style={{ textAlign: 'center', ...(art ? {} : { marginTop: 'auto' }) }}>
      {art}
      {/* **名前はどの職でも出す (ボスだけは出さない。D-BOSSNAME-001)。** 以前は右ペインに出していたが、そこをとくぎ一覧にしたので
          消えてしまい、体力を見抜ける 5 職 (sage/seer/miko/mage/ninja) 以外の 11 職では
          「あらわれた!」を送った後に敵の名前を確認する手段が無くなっていた。絵は species と
          tint の色違いが多く (いわのゴーレム / こけむしゴーレム 等)、絵だけでは判別できない。
          体力を見抜ける職は下の HpBar が名前も出すので、そちらに任せて二重に出さない。 */}
      {!showEnemyVitals && !defeated && !boss && (
        <div style={{ fontSize: '0.85em', color: '#fff', textShadow: TEXT_SHADOW, marginTop: '0.2em' }}>
          {state.monster.name}
        </div>
      )}
      {showEnemyVitals && !defeated && (
        <>
          {boss ? <div style={{ marginTop: '0.3em', fontSize: '0.78em', color: '#fff', textShadow: TEXT_SHADOW, fontFamily: 'ui-monospace, monospace' }}>HP ？</div>
            : <HpBar name={state.monster.name} hp={monsterHp} maxHp={state.monster.maxHp} labelColor="#fff" />}
          {/* ため/回復を使う敵は生の MP を「バー」で見せる (「あと何回」の答えは出さず、
              残量から尽きるタイミングを予想させる)。通常攻撃だけの敵は MP を使わないので
              出さない (混乱防止)。数値は出してよい (maxMp は遭遇ごとに分散 + 発動は確率
              なので、見えても厳密な予想はできない)。
              fill 色だけ脅威種別で出し分ける (回復=緑/ため=橙。色は"答え"でなく"何を警戒
              するか"の手がかり — レビュー ★★)。 */}
          {monsterDef?.ability && state.monster.maxMp > 0 && (
            <div style={{ maxWidth: 340, margin: '0.1em auto 0', textAlign: 'left' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.68em', color: 'rgba(255,255,255,0.85)', textShadow: TEXT_SHADOW }}>
                <span>MP</span>
                <span style={{ fontFamily: 'ui-monospace, monospace' }}>{state.monster.mp} / {state.monster.maxMp}</span>
              </div>
              <div style={{ height: 5, background: 'var(--color-track-bg)', borderRadius: 3, overflow: 'hidden' }}>
                <div style={{ width: `${(state.monster.mp / state.monster.maxMp) * 100}%`, height: '100%', background: monsterDef.ability === 'healer' ? '#5fc37e' : '#e8802e', transition: 'width 300ms ease' }} />
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** 右の窓が伸びてよい高さ (px) = フィールドの上端から下段の下端まで。測れないとき (jsdom など) は undefined。 */
function useWindowRoom(fieldRef: RefObject<HTMLDivElement | null>, bottomRef: RefObject<HTMLDivElement | null>): number | undefined {
  const [room, setRoom] = useState<number>();
  useLayoutEffect(() => {
    const field = fieldRef.current, bottom = bottomRef.current;
    if (!field || !bottom || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const h = bottom.getBoundingClientRect().bottom - field.getBoundingClientRect().top;
      setRoom(h > 0 ? Math.floor(h) : undefined);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(field);
    ro.observe(bottom);
    return () => ro.disconnect();
  }, [fieldRef, bottomRef]);
  return room;
}

/** 行がタップの下限 (2.4em) のままでは窓が伸びられる高さに入らないとき true。行を少しつめて (.dq-window-compact)
 *  スクロールなしで入れる。行の数から決めるので、つめたあとに測りなおして揺れることはない。 */
function useCompactRows(windowRef: RefObject<HTMLDivElement | null>, room: number | undefined, contentKey: string): boolean {
  const [compact, setCompact] = useState(false);
  useLayoutEffect(() => {
    const el = windowRef.current;
    if (!el || room === undefined) { setCompact(false); return; }
    const rows = el.querySelectorAll('button').length;
    const em = parseFloat(getComputedStyle(el.querySelector('button') ?? el).fontSize) || 16;
    const st = getComputedStyle(el);
    const chrome = parseFloat(st.paddingTop) + parseFloat(st.paddingBottom) + parseFloat(st.borderTopWidth) + parseFloat(st.borderBottomWidth) + parseFloat(st.rowGap || '0') * Math.max(0, rows - 1);
    setCompact(rows * em * 2.4 + chrome > room);
  }, [windowRef, room, contentKey]);
  return compact;
}

/**
 * DQ 風コマンド窓の 1 行 (styles.css の .dq-command)。
 *
 * 左のコマンド窓は `gridTemplateRows: repeat(行数, 1fr)` で行を等分するので `minHeight: 0` に
 * して行をセル高さに合わせる。**右のとくぎ一覧はスクロールさせたいので逆**に、
 * `.dq-command { min-height: 2.4em }` (= 自分で決めたタップ下限) を残したまま
 * `flexShrink: 0` で縮まないようにする。両方とも縮めると、枠に収まっているように
 * 見えて 1 行 0.7em まで潰れ、押せない行が並ぶ (レビュー実測 ★★★)。
 * `plain` は枠なしの行 (左のコマンドと相手を選ぶ窓。styles の .dq-command-plain)。plain の cursor は ▸ を出したままにする
 * (文字に ▸ を足さないので、ボタンの名前は変わらない)。
 */
/** se: 押したときの効果音 (D-SOUND-001)。ふつうは select、もどる は cancel。expanded: 一覧を開くコマンドの開閉 (読み上げ用)。 */
function DqRow({ label, onClick, disabled, cursor = false, fill = true, plain = false, se = 'select', expanded }: { label: string; onClick: () => void; disabled: boolean; cursor?: boolean; fill?: boolean; plain?: boolean; se?: SeId; expanded?: boolean }) {
  return (
    <button
      type="button"
      className={plain ? `dq-command dq-command-plain${cursor ? ' dq-command-current' : ''}` : 'dq-command'}
      onClick={() => { soundPlayer.playSe(se); onClick(); }}
      disabled={disabled}
      aria-expanded={expanded}
      style={fill ? { width: '100%', minHeight: 0 } : { width: '100%', flexShrink: 0 }}
    >
      {cursor && !plain ? `▸ ${label}` : label}
    </button>
  );
}

/** 全幅メッセージ窓 (固定 4 行高さ)。打ち終えた行はそのまま、最後の行だけをタイプする。
 *  送りの判断は親の advance (窓のタップも全画面送り面と同じ処理)。 */
function DqMessageWindow({ lines, typingKey, onTyped, skipRef, onAdvance }: {
  lines: readonly string[];
  /** 最後の行の識別子。変わったら打ち直す (同じ文が続いても 1 行ずつ止める)。 */
  typingKey: string;
  onTyped: () => void;
  skipRef: MutableRefObject<(() => void) | null>;
  onAdvance: () => void;
}) {
  // message は最後の 1 行だけを打つ。result (報酬行) は従来どおり全行をまとめて打つ。
  const typingAll = !typingKey.startsWith('message-');
  const before = typingAll ? [] : lines.slice(0, -1);
  const typing = typingAll ? lines : lines.slice(-1);
  // 折り返しで 4 行を こえても、打っている 最新の 行が 窓の 下に 見えるよう 追従する。
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const follow = () => { el.scrollTop = el.scrollHeight; };
    follow();
    const mo = new MutationObserver(follow);
    mo.observe(el, { childList: true, subtree: true, characterData: true });
    return () => mo.disconnect();
  }, []);
  return (
    <div
      ref={boxRef}
      className="dq-message"
      onClick={onAdvance}
      style={{
        ...WINDOW,
        height: '100%',
        overflowY: 'auto',
        padding: '0.4em 0.7em',
        fontSize: '0.9em',
        lineHeight: 1.6,
        color: '#fff',
        textShadow: TEXT_SHADOW,
        cursor: 'pointer',
      }}
    >
      {before.map((l, i) => (
        <div key={i}><span aria-hidden>{l}</span></div>
      ))}
      <TypedLines key={typingKey} lines={typing} onDone={onTyped} skipRef={skipRef} />
    </div>
  );
}
