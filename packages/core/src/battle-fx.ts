/**
 * 戦闘の行に「どの技が、だれに当たったか」を付ける (D-SKILLFX-001)。画面がエフェクトを選ぶための事実だけで、
 * 計算には使わない。見た目 (色・形) は画面の側 (apps/web の lib/battle-fx) が決める。
 */
import { type Combatant } from './battle-combatant.js';
import { type TurnEvent } from './battle-state.js';
import { type CombatSides } from './combat-target.js';
import { type Element } from './elements.js';
import { type SkillEffect } from './skills.js';
import { statusApplyText, type StatusId } from './statuses.js';

/** stance = 見切りなどの構え、drain = すいこみ、dispel = 相手の強化を消す。 */
export type TurnFxKind = 'damage' | 'magic' | 'drain' | 'recoil' | 'heal' | 'mp' | 'revive' | 'cleanse' | 'dispel' | 'status' | 'stance';

export interface TurnFx {
  kind: TurnFxKind;
  /** 当たる相手 (その陣営の何番目か)。 */
  to: { side: 'ally' | 'enemy'; i: number };
  /** 使った人 (その陣営の何番目か)。 */
  by?: { side: 'ally' | 'enemy'; i: number };
  /** とくぎの id (SKILLS のキー)。敵の技・どうぐには無い。 */
  skill?: string;
  element?: Element;
  status?: StatusId;
  /** 敵の大技 (ため・型の大技・自爆)。 */
  heavy?: true;
  /** 技の名前だけを言う行 (結果は次の行から)。 */
  cast?: true;
  /** 外れた・効かなかった。 */
  miss?: true;
}
export type FxSpec = Pick<TurnFx, 'kind' | 'skill' | 'element' | 'status' | 'heavy'>;

/** 行の列 → その戦闘の両陣営 (hpRecordingEvents が入れる)。無い列 (単体テストなど) には何も付けない。 */
const SIDES = new WeakMap<TurnEvent[], () => CombatSides>();
export function trackFxSides(events: TurnEvent[], sides: () => CombatSides): void { SIDES.set(events, sides); }

function place(events: TurnEvent[], c: Combatant): TurnFx['to'] | undefined {
  const sides = SIDES.get(events)?.();
  if (!sides) return undefined;
  const a = sides.allies.indexOf(c);
  if (a >= 0) return { side: 'ally', i: a };
  const e = sides.enemies.indexOf(c);
  return e >= 0 ? { side: 'enemy', i: e } : undefined;
}

/** events[at] に付ける (行が無ければ何もしない)。 */
function put(events: TurnEvent[], at: number, spec: FxSpec, target: Combatant, by: Combatant, more: Pick<TurnFx, 'cast' | 'miss'> = {}): void {
  const e = events[at];
  const to = place(events, target);
  if (!e || !to) return;
  const from = place(events, by);
  e.fx = { ...spec, to, ...(from ? { by: from } : {}), ...more };
}

/** 技の名前だけの行 (最後に積んだ行) に付ける。相手は代表の 1 人。 */
export function fxCast(events: TurnEvent[], spec: FxSpec, target: Combatant | undefined, by: Combatant): void {
  if (target) put(events, events.length - 1, spec, target, by, { cast: true });
}

/** from 以降に積んだ、by から target への攻撃の行に付ける。反撃・とげ には付けない。 */
export function fxHits(events: TurnEvent[], from: number, spec: FxSpec, target: Combatant, by: Combatant): void {
  const actor = place(events, by)?.side === 'enemy' ? 'monster' : 'player';
  let any = false;
  for (let i = from; i < events.length; i++) {
    const e = events[i]!;
    if (e.actor !== actor || e.fx || e.text.includes('はとげに')) continue; // とげは、刺さる側が攻撃した側でも同じ actor になる
    if (e.damage === undefined) { if (e.text.endsWith('は身をかわした!')) { put(events, i, spec, target, by, { miss: true }); any = true; } continue; }
    put(events, i, spec, target, by, e.damage > 0 ? {} : { miss: true });
    any = true;
  }
  if (!any && from < events.length) put(events, from, spec, target, by, { miss: true }); // かわした・はね返した
}

/** from 以降のはじめの行に付ける (回復・強化・弱体)。 */
export function fxFirst(events: TurnEvent[], from: number, spec: FxSpec, target: Combatant, by: Combatant): void {
  // 「しかし 〜には きかなかった!」「なにも おこらなかった!」。前からの同じ状態が残っていても、効かなければ miss。
  const missed = events[from]?.text.startsWith('しかし ') || (spec.kind === 'status' && !(target.statuses ?? []).some((s) => s.id === spec.status));
  put(events, from, spec, target, by, missed ? { miss: true } : {});
}

/** とくぎ・どうぐの効果 1 つの種類。 */
export function fxSpecOf(effect: SkillEffect, skill?: string): FxSpec {
  const id = skill ? { skill } : {};
  switch (effect.kind) {
    case 'damage': return { kind: 'damage', ...id, ...(effect.element ? { element: effect.element } : {}) };
    case 'fixedDamage': return { kind: 'magic', ...id, ...(effect.element ? { element: effect.element } : {}) };
    case 'heal': return { kind: effect.target === 'oneDownAlly' ? 'revive' : 'heal', ...id };
    case 'restoreMp': return { kind: 'mp', ...id };
    case 'recoil': return { kind: 'recoil', ...id };
    case 'cleanse': return { kind: effect.target === 'oneEnemy' || effect.target === 'allEnemies' ? 'dispel' : 'cleanse', ...id };
    case 'status': return { kind: 'status', status: effect.status, ...id };
  }
}

/** あとから差し込んだ技の名乗りの行 (events[at]) に付ける。次の行の相手に合わせ、全員に外れて行が無ければ、はじめの効果の相手にする。 */
export function fxName(events: TurnEvent[], at: number, effect: SkillEffect, target: Combatant | undefined, by: Combatant, skill: string): void {
  const next = events[at + 1]?.fx;
  if (next?.skill === skill) events[at]!.fx = { ...next, cast: true };
  else if (target) put(events, at, fxSpecOf(effect, skill), target, by, { cast: true });
}

/** とくぎ・どうぐの効果 1 つを target に使ったあと、積まれた行に付ける。 */
export function fxEffect(events: TurnEvent[], from: number, effect: SkillEffect, target: Combatant, by: Combatant, skill?: string): void {
  const spec = fxSpecOf(effect, skill);
  if (effect.kind !== 'damage' && effect.kind !== 'fixedDamage') { fxFirst(events, from, spec, target, by); return; }
  fxHits(events, from, spec, target, by);
  if (effect.kind !== 'damage' || !effect.inflict) return;
  const text = statusApplyText(effect.inflict.status, target.name);
  for (let i = from; i < events.length; i++) if (events[i]!.text === text) put(events, i, { kind: 'status', status: effect.inflict.status, ...(skill ? { skill } : {}) }, target, by);
}
