/**
 * 状態を能力で消す (D-SUPPORT-002)。補助の じゅもん は戦いのおわりまで続く (StatusInstance.lasting) ので、消す手で駆け引きにする。
 *
 * - 味方の強化を消す: 敵の「かき消しの いき」(MonsterDebuff.cancel 'buffs')。
 * - 敵の強化を消す: 味方の「うちけし」(cleanse を敵に向ける。support-spells.ts)。ため も止める。
 * - 弱体を消す: 味方は今までの浄化 (cleanse。めざましのすず・浄化・払串)、敵は「みぶるい」(MonsterDebuff.cancel 'ailments')。
 * 消えたら 1 行「〜の 守りの光が かき消された!」(補助の じゅもん は とくぎ名、ほかは状態の名前)。
 */
import { fxCast, fxFirst } from './battle-fx.js';
import { type Combatant } from './battle-combatant.js';
import { type TurnEvent } from './battle-state.js';
import { AILMENT_IDS, STATUS_REGISTRY, type StatusId, type StatusInstance } from './statuses.js';
import { type MonsterCancel, type MonsterDef } from './battle-monsters.js';
import { groupBuffTargets } from './battle-group-buff.js';
import { BATTLE_TUNING } from './battle-tuning.js';

/** 消せる強化。自分の 1 手の構え (かくれみ・九字切り・仁王立ち) は入れない。 */
export const BUFF_IDS: ReadonlySet<StatusId> = new Set<StatusId>(['atkUp', 'defUp', 'agiUp', 'thorns', 'magicReflect']);

/** 何を消すか。buffs = 強化、ailments = 弱体 (AILMENT_IDS)。 */
export type CancelKind = 'buffs' | 'ailments';
/** 敵の消す技の種類。both = 味方の強化と、自分の弱体を いっぺんに消す (D-FINALE-FB-001)。 */
export type MonsterCancelKind = CancelKind | 'both';
const kindsOf = (k: MonsterCancelKind): readonly CancelKind[] => (k === 'both' ? ['buffs', 'ailments'] : [k]);
const IDS: Readonly<Record<CancelKind, ReadonlySet<StatusId>>> = { buffs: BUFF_IDS, ailments: AILMENT_IDS };

/** 消えたときの 1 行。 */
export function statusCancelText(inst: StatusInstance, targetName: string): string {
  return `${targetName}の ${inst.source ?? STATUS_REGISTRY[inst.id].name}が かき消された!`;
}

/** 消せるものがあるか (強化を消す側は ため も数える)。 */
export function hasCancellable(c: Combatant, kind: CancelKind): boolean {
  return c.hp > 0 && ((c.statuses ?? []).some((s) => IDS[kind].has(s.id)) || (kind === 'buffs' && c.charging));
}

/** c の kind を消し、消えたものごとに 1 行。強化を消すときは ため も止める。消えた数を返す。 */
export function cancelStatuses(c: Combatant, kind: CancelKind, events: TurnEvent[], actor: TurnEvent['actor']): number {
  const ids = IDS[kind];
  const gone = (c.statuses ?? []).filter((s) => ids.has(s.id));
  if (gone.length) c.statuses = c.statuses!.filter((s) => !ids.has(s.id));
  for (const s of gone) events.push({ actor, text: statusCancelText(s, c.name) });
  if (kind === 'buffs' && c.charging) {
    c.charging = false;
    events.push({ actor, text: `${c.name}の ためた ちからが かき消された!` });
    return gone.length + 1;
  }
  return gone.length;
}

// ─── 敵の 消す技 (MonsterDef.cancels) ───────────────────────────

/** 消す技の相手: buffs = 生きている味方、ailments = 自分の群れ (1 体の戦いでは自分)。 */
function cancelTargets(kind: CancelKind, self: Combatant, allies: readonly Combatant[], group?: readonly Combatant[]): Combatant[] {
  return kind === 'buffs' ? allies.filter((a) => a.hp > 0) : groupBuffTargets(self, group);
}

/** いま使える消す技 (先頭から: MP が足り、消せるものがある)。 */
export function pickMonsterCancel(def: MonsterDef | undefined, self: Combatant, allies: readonly Combatant[], group?: readonly Combatant[]): MonsterCancel | undefined {
  return (def?.cancels ?? []).find((c) => self.mp >= BATTLE_TUNING.monsterDebuffMpCost && kindsOf(c.kind).some((k) => cancelTargets(k, self, allies, group).some((t) => hasCancellable(t, k))));
}

/** 消す技を使う (pay = MP を払うか。ボスの型の手は払わない)。 */
export function useMonsterCancel(enemy: Combatant, c: MonsterCancel, allies: readonly Combatant[], events: TurnEvent[], group?: readonly Combatant[], pay = true): void {
  if (pay) enemy.mp = Math.max(0, enemy.mp - BATTLE_TUNING.monsterDebuffMpCost);
  events.push({ actor: 'monster', text: `${enemy.name}の ${c.name}!` });
  fxCast(events, { kind: c.kind === 'ailments' ? 'cleanse' : 'dispel' }, c.kind === 'ailments' ? enemy : allies.find((a) => a.hp > 0), enemy);
  let n = 0;
  for (const k of kindsOf(c.kind)) for (const t of cancelTargets(k, enemy, allies, group)) {
    const from = events.length;
    const gone = cancelStatuses(t, k, events, 'monster');
    if (gone) fxFirst(events, from, { kind: k === 'buffs' ? 'dispel' : 'cleanse' }, t, enemy);
    n += gone;
  }
  if (n === 0) events.push({ actor: 'monster', text: 'しかし なにも おこらなかった!' });
}
