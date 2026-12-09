/**
 * パーティの仲間 (D-PARTY-001)。ギルドで入れた冒険者を Combatant にし、戦闘で自動で動かす。
 * (公開 API は battle.ts から再エクスポート)
 *
 * - 強さは `playerCombatant(職, 仲間の Lv)`。仲間の Lv は自分の経験値から (D-PARTY-002 §11、partyDefsOf)。
 *   level の無い定義 (RecruitDef) は主人公のジョブ Lv。
 * - 手は職のとくぎから: 全体回復 (味方の誰かが HP 50% 未満) → 敵 2 体以上なら全体技 →
 *   それ以外は HP がいちばん低い敵を相手にした 1 対 1 の autoBattleAction。
 */
import { SKILLS } from './skills.js';
import { skillMpCostOf, skillsForJob } from './battle-job-skills.js';
import { type Combatant, playerCombatant } from './battle-combatant.js';
import { type AllyMode, type Command, type BattleState } from './battle-state.js';
import { autoBattleAction } from './battle-auto.js';
import { downed } from './combat-target.js';
import { skillTargetsDownAlly } from './revive.js';
import { isSupportWorth, supportPick } from './support-spells.js';
import { skillTargetsOneAlly } from './battle-items.js';
import type { RecruitDef } from './recruits.js';
import type { GearSelection } from './equipment.js';

/** からだが空の仲間に自動で着せる防具と、着せはじめる Lv (D-PARTY-004 §9: 最初の Lv1 から)。 */
export const PARTY_ARMOR = { id: 'ar-cloth', fromLevel: 1 } as const;
/** 全体回復を使う目安 (味方の誰かがこの割合を下回ったら)。 */
const PARTY_HEAL_BELOW = 0.5;
/** さくせん ごとの回復の目安 (D-PARTY-004 §1)。ガンガン・じゅもんせつやく は 25%、いのちだいじに は 65%。 */
const TACTIC_HEAL_BELOW: Record<Exclude<AllyMode, 'manual'>, number> = { gangan: 0.25, inochi: 0.65, jumon: 0.25 };

/** 持ちこしの HP/MP (仲間の id ごと)。値が無い仲間は全快。 */
export interface PartyCarry {
  hp?: Readonly<Record<string, number>>;
  mp?: Readonly<Record<string, number>>;
}

/** 仲間 1 人の定義。level があればその Lv、無ければ主人公のジョブ Lv で戦う。gear は着ている装備 (D-PARTY-004)。 */
export type PartyMemberDef = Pick<RecruitDef, 'id' | 'name' | 'archetype'> & { level?: number; gear?: GearSelection | undefined };

/** 仲間が戦闘で着る装備: 着ている装備に、からだが空なら PARTY_ARMOR を足す (B2)。 */
export function partyMemberGear(gear: GearSelection | undefined, level: number): GearSelection {
  return { ...gear, ...(!gear?.armor && level >= PARTY_ARMOR.fromLevel ? { armor: { id: PARTY_ARMOR.id } } : {}) };
}

/** 戦闘に出る仲間 (倒れた仲間 = HP 0 の持ちこしは出ない) を、入れている順に。 */
export function partyMembers(list: readonly PartyMemberDef[], jobLevel: number, carry: PartyCarry = {}): Array<{ id: string; combatant: Combatant }> {
  const out: Array<{ id: string; combatant: Combatant }> = [];
  for (const r of list) {
    const c = partyMemberCombatant(r, jobLevel, carry);
    if (c.hp <= 0) continue;
    out.push({ id: r.id, combatant: c });
  }
  return out;
}

/** 仲間 1 人の Combatant (持ちこしの HP/MP つき。倒れていても返す)。戦闘とフィールドの回復 (D-PARTY-003) が同じ強さで数える。 */
export function partyMemberCombatant(r: PartyMemberDef, jobLevel: number, carry: PartyCarry = {}): Combatant {
  const lv = r.level ?? jobLevel;
  const c = playerCombatant(r.archetype, lv, 1, r.name, undefined, undefined, partyMemberGear(r.gear, lv));
  const hp = carry.hp?.[r.id];
  const mp = carry.mp?.[r.id];
  if (hp !== undefined) c.hp = Math.max(0, Math.min(c.maxHp, Math.floor(hp)));
  if (mp !== undefined) c.mp = Math.max(0, Math.min(c.maxMp, Math.floor(mp)));
  return { ...c, job: { archetype: r.archetype, level: lv } };
}

export function partyCombatants(list: readonly PartyMemberDef[], jobLevel: number, carry: PartyCarry = {}): Combatant[] {
  return partyMembers(list, jobLevel, carry).map((m) => m.combatant);
}

const isPartyHeal = (kind: string) => !!SKILLS[kind]?.effects.some((e) => e.kind === 'heal' && e.target === 'allAllies');
/** 味方 1 人を回復するとくぎ (聖光の癒し など。D-PARTY-003)。 */
const isOneAllyHeal = (kind: string) => !!SKILLS[kind]?.effects.some((e) => e.kind === 'heal' && e.target === 'oneAlly');
const isAreaAttack = (kind: string) => !!SKILLS[kind]?.effects.some((e) => (e.kind === 'damage' || e.kind === 'fixedDamage') && e.target === 'allEnemies');

/** 全回復 (割合 1) を使う目安: いちばん弱った人の HP がこの割合を下回ったとき (D-REVIVE-001)。 */
const FULL_HEAL_BELOW = 0.3;
const healRatioOf = (kind: string) => Math.max(0, ...(SKILLS[kind]?.effects ?? []).map((e) => (e.kind === 'heal' ? e.ratio ?? 0 : 0)));
/** 条件に合う回復のとくぎの番号。MP が足りるものだけ。弱った人が FULL_HEAL_BELOW 未満なら いちばん大きい回復、ほかは いちばん小さい回復。 */
function healPick(skills: readonly { kind: string }[], ally: Combatant, pred: (kind: string) => boolean, worst: number): number {
  const ok = skills.map((k, i) => ({ i, r: healRatioOf(k.kind) })).filter(({ i }) => pred(skills[i]!.kind) && ally.mp >= skillMpCostOf(ally, skills[i]!.kind));
  if (!ok.length) return -1;
  const pick = ok.reduce((a, b) => (worst < FULL_HEAL_BELOW ? (b.r > a.r ? b : a) : b.r < a.r ? b : a));
  return pick.i;
}

const isHealSkill = (kind: string) => !!SKILLS[kind]?.effects.some((e) => e.kind === 'heal');
const isCritCharge = (kind: string) => !!SKILLS[kind]?.effects.some((e) => e.kind === 'status' && e.status === 'critCharge');
const isDamageSkill = (kind: string) => !!SKILLS[kind]?.effects.some((e) => e.kind === 'damage' || e.kind === 'fixedDamage');

/** 仲間の 1 手。targetIndex は「生きている敵の中で何番目か」(resolveTargets の数え方)。
 *  味方 1 人を回復するとくぎのときだけ「生きている味方の中で何番目か」。
 *  tactic (♥2 の さくせん。D-PARTY-004) は回復の目安と、とくぎの使い方だけを変える (新しい戦闘ルールは足さない):
 *  - gangan: 回復は HP 25% 未満の時だけ。とくぎを優先 (1 対 1 の先読みが とくぎ を選ばなければ 攻撃のとくぎ)
 *  - inochi: 回復は 65% 未満で。敵の「ため」には防御 (parry のとくぎがあれば parry)
 *  - jumon: とくぎは使わず たたかう (回復だけは 25% 未満で使う) */
export function allyAutoAction(state: BattleState, allyIndex: number, turnSeed?: number, tactic?: AllyMode): { command: Command; skillIndex: number; targetIndex: number } {
  if (!tactic || tactic === 'manual') return baseAutoAction(state, allyIndex, turnSeed, PARTY_HEAL_BELOW);
  const healBelow = TACTIC_HEAL_BELOW[tactic];
  const allies = state.allies ?? [state.player];
  const ally = allies[allyIndex]!;
  const skills = ally.job ? skillsForJob(ally.job.archetype, ally.job.level) : [];
  const canCast = ally.mp >= skillMpCostOf(ally);
  const living = (state.enemies ?? [state.monster]).filter((e) => e.hp > 0);
  if (tactic === 'inochi' && living.some((e) => e.charging)) {
    const parry = skills.findIndex((k) => SKILLS[k.kind]?.parry);
    return canCast && parry >= 0 ? { command: 'skill', skillIndex: parry, targetIndex: 0 } : { command: 'guard', skillIndex: 0, targetIndex: 0 };
  }
  const a = baseAutoAction(state, allyIndex, turnSeed, healBelow);
  const kind = a.command === 'skill' ? skills[a.skillIndex]?.kind ?? '' : '';
  if (tactic === 'jumon' && a.command === 'skill' && !isHealSkill(kind)) return { command: 'attack', skillIndex: 0, targetIndex: weakestIndex(living) };
  if (tactic === 'gangan' && a.command !== 'skill' && canCast && living.length > 0) {
    const dmg = skills.findIndex((k) => isDamageSkill(k.kind));
    if (dmg >= 0) return { command: 'skill', skillIndex: dmg, targetIndex: a.targetIndex };
  }
  return a;
}

/** 生きている敵のうち HP がいちばん低い敵の番号。 */
const weakestIndex = (living: readonly Combatant[]) => (living.length ? living.indexOf(living.reduce((a, b) => (b.hp < a.hp ? b : a))) : 0);

function baseAutoAction(state: BattleState, allyIndex: number, turnSeed: number | undefined, healBelow: number): { command: Command; skillIndex: number; targetIndex: number } {
  const allies = state.allies ?? [state.player];
  const ally = allies[allyIndex]!;
  const skills = ally.job ? skillsForJob(ally.job.archetype, ally.job.level) : [];
  const cost = skillMpCostOf(ally);
  const living = (state.enemies ?? [state.monster]).filter((e) => e.hp > 0);
  const canCast = ally.mp >= cost;
  // 倒れた仲間がいて、生き返らせるとくぎの MP があれば、まず起こす (D-REVIVE-001。番号は倒れた味方の何番目か = 先頭)。
  const revive = skills.findIndex((k) => skillTargetsDownAlly(k.kind) && ally.mp >= skillMpCostOf(ally, k.kind));
  if (revive >= 0 && downed(allies).length > 0) return { command: 'skill', skillIndex: revive, targetIndex: 0 };
  const livingAllies = allies.filter((a) => a.hp > 0);
  const hurt = livingAllies.some((a) => a.hp < a.maxHp * healBelow);
  // 回復は、いちばん弱った人が FULL_HEAL_BELOW を下回れば 全回復 (MP が足りれば)、ほかは いつもの回復。
  const worst = livingAllies.length ? Math.min(...livingAllies.map((a) => a.hp / a.maxHp)) : 1;
  const heal = healPick(skills, ally, isPartyHeal, worst);
  if (heal >= 0 && hurt) return { command: 'skill', skillIndex: heal, targetIndex: 0 };
  // 全体回復が無ければ、味方 1 人の回復を HP の割合がいちばん低い味方 (主人公を含む) に。
  const oneHeal = healPick(skills, ally, isOneAllyHeal, worst);
  if (oneHeal >= 0 && hurt) {
    const lowest = livingAllies.reduce((a, b) => (b.hp / b.maxHp < a.hp / a.maxHp ? b : a));
    return { command: 'skill', skillIndex: oneHeal, targetIndex: livingAllies.indexOf(lowest) };
  }
  // 補助の じゅもん (D-SUPPORT-001/002): 戦いのおわりまで続くので、ボス・群れ・HP の多い敵には 1 回ずつ (まだ効いていない相手にだけ)。うちけし は敵に強化か ため があれば。
  const worth = isSupportWorth(living, livingAllies, !!state.story);
  const support = supportPick(skills, (k) => ally.mp >= skillMpCostOf(ally, k), () => worth, livingAllies, living);
  if (support) return { command: 'skill', ...support };
  // メタル 1 体には 確定会心 (九字切り) をためてから たたく (D-METAL-001。確定ダメージの武器なら ためても 1 なので使わない)。
  const kuji = skills.findIndex((k) => isCritCharge(k.kind));
  if (living.length === 1 && living[0]!.ironDef && !ally.weaponFixedDamage && kuji >= 0) return (ally.statuses ?? []).some((x) => x.id === 'critCharge') || ally.mp < skillMpCostOf(ally, skills[kuji]!.kind) ? { command: 'attack', skillIndex: 0, targetIndex: 0 } : { command: 'skill', skillIndex: kuji, targetIndex: 0 };
  const area = skills.findIndex((k) => isAreaAttack(k.kind));
  if (canCast && area >= 0 && living.length >= 2) return { command: 'skill', skillIndex: area, targetIndex: 0 };
  if (living.length === 0) return { command: 'attack', skillIndex: 0, targetIndex: 0 };
  const targetIndex = weakestIndex(living);
  const target = living[targetIndex]!;
  if (skills.length === 0) return { command: 'attack', skillIndex: 0, targetIndex };
  // その仲間から見た 1 対 1 にして、主人公の自動戦闘と同じ選び方を使う。道具は持たない。
  const view: BattleState = { ...state, player: ally, monster: target, playerSkill: skills[0]!, playerSkills: skills, herbs: 0, tonics: 0 };
  delete view.allies;
  delete view.enemies;
  const a = autoBattleAction(view, turnSeed);
  // 1 対 1 の先読みで味方 1 人へのとくぎ (回復・補助) を選んだら、今までどおり自分に (敵の番号を味方の番号に使わない)。
  if (a.command === 'skill' && canCast) return { command: 'skill', skillIndex: a.skillIndex, targetIndex: skillTargetsOneAlly(skills[a.skillIndex]?.kind ?? '') ? livingAllies.indexOf(ally) : targetIndex };
  if (a.command === 'guard') return { command: 'guard', skillIndex: 0, targetIndex };
  return { command: 'attack', skillIndex: 0, targetIndex };
}
