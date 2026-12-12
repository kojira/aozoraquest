/**
 * MP の少ない 補助の じゅもん (D-SUPPORT-001)。
 *
 * - 守備↑ (味方 1 人／みんな)・素早さ↑ (味方 1 人)・敵の素早さ↓・敵の攻撃↓ (1 体／みんな) を、いまある状態
 *   (defUp / agiUp / agiDown / atkDown) で行う。新しい状態は足さない。
 * - SKILLS への登録はここで行う (skills.ts は 800 行の上限にあるので増やさない。revive.ts と同じやり方)。
 *   覚える職と Lv は battle-job-skills の JOB_KITS。
 * - MP は回復のとくぎ (BATTLE_TUNING.skillMpCost) の半分 (SUPPORT_MP_FACTOR)。
 * - 戦いのおわりまで続く (D-SUPPORT-002。状態の lasting)。消えるのは能力で消されたときだけ (cancel-statuses.ts)。
 *   重ねがけは状態の restack (refresh) のとおり: 倍率は上書き (足し算で強くはならない)。
 * - うちけし (賢者): 敵みんなの強化を消し、ため も止める (cleanse を敵に向ける)。
 * - 仲間の おまかせ／さくせん は supportPick で使う (battle-party)。1 戦に 1 回 (消されたら かけなおす)。
 */
import { EFFECT_HANDLERS, SKILLS, type SkillDef } from './skills.js';
import { orderAgi, statusApplyText, type StatusId } from './statuses.js';
import type { Combatant } from './battle-combatant.js';
import { BUFF_IDS, cancelStatuses, hasCancellable } from './cancel-statuses.js';
import { MONSTERS_BY_ID } from './battle-monsters.js';
import { upcomingStep } from './battle-boss-pattern.js';

/** 倍率。守備↑・攻撃↓ は状態の既定 (受けるダメージ／与えるダメージ ×0.7。防陣・ディスコードと同じ)。
 *  素早さは行動順と回避の両方に掛かる (statuses の orderAgi)。既定 (×1.5／×0.6) より弱め。 */
export const SUPPORT_MAGNITUDE: Readonly<Record<'defUp' | 'agiUp' | 'agiDown' | 'atkDown', number>> = { defUp: 0.7, agiUp: 1.3, agiDown: 0.7, atkDown: 0.7 };

const spell = (id: string, status: keyof typeof SUPPORT_MAGNITUDE, target: 'oneAlly' | 'allAllies' | 'enemy' | 'allEnemies'): SkillDef => ({
  id,
  effects: [{ kind: 'status', status, target, turns: 1, lasting: true, magnitude: SUPPORT_MAGNITUDE[status] }],
});

/** 足すとくぎ。 */
export const SUPPORT_SKILLS: Readonly<Record<string, SkillDef>> = {
  'support-guard-one': spell('support-guard-one', 'defUp', 'oneAlly'), // 味方 1 人の守備↑ (聖騎士)
  'support-guard-all': spell('support-guard-all', 'defUp', 'allAllies'), // 味方みんなの守備↑ (巫女)
  'support-haste-one': spell('support-haste-one', 'agiUp', 'oneAlly'), // 味方 1 人の素早さ↑ (詩人・冒険者)
  'support-slow-one': spell('support-slow-one', 'agiDown', 'enemy'), // 敵 1 体の素早さ↓ (魔法使い)
  'support-slow-all': spell('support-slow-all', 'agiDown', 'allEnemies'), // 敵みんなの素早さ↓ (賢者)
  'support-weaken-one': spell('support-weaken-one', 'atkDown', 'enemy'), // 敵 1 体の攻撃↓ (予言者)
  'support-weaken-all': spell('support-weaken-all', 'atkDown', 'allEnemies'), // 敵みんなの攻撃↓ (吟遊詩人)
  'support-dispel-all': { id: 'support-dispel-all', effects: [{ kind: 'cleanse', target: 'allEnemies' }] }, // 敵みんなの強化を消す・ため を止める (賢者。D-SUPPORT-002)
};
Object.assign(SKILLS, SUPPORT_SKILLS);

// status: lasting の効果は、付いた状態に「戦いのおわりまで」と とくぎ名 (消えたときの 1 行) を書く。
const statusHandler = EFFECT_HANDLERS.status;
EFFECT_HANDLERS.status = (effect, ctx) => {
  statusHandler(effect, ctx);
  if (effect.kind !== 'status' || !effect.lasting) return;
  const target = effect.target === 'self' ? ctx.attacker : ctx.defender;
  const inst = (target.statuses ?? []).find((s) => s.id === effect.status);
  if (!inst) return;
  Object.assign(inst, { lasting: true, source: ctx.skillName });
  // 付いた 1 行に「(ずっと)」= ターンで消えない (画面に状態のしるしは無いので、ここで知らせる)。
  const line = [...ctx.events].reverse().find((e) => e.text === statusApplyText(effect.status, target.name));
  if (line) line.text += ' (ずっと)';
};
// cleanse: 敵に向けたら強化を消す (うちけし)。味方へは今までどおり弱体を消す。
const cleanseHandler = EFFECT_HANDLERS.cleanse;
EFFECT_HANDLERS.cleanse = (effect, ctx) => {
  if (effect.kind !== 'cleanse' || (effect.target !== 'oneEnemy' && effect.target !== 'allEnemies')) return cleanseHandler(effect, ctx);
  if (ctx.defender.hp > 0 && !cancelStatuses(ctx.defender, 'buffs', ctx.events, ctx.actorSide ?? 'player')) ctx.events.push({ actor: ctx.actorSide ?? 'player', text: dispelMissText(ctx.defender) });
};

/** うちけし で何も消えなかったときの 1 行。前ぶれのあと、まだ立てていない強化 (ボスの型のつぎの手) なら そう言う
 *  (合図のターンに出すと空ぶりする理由が分かるように。D-DEVPLAY-BUGS-002 L-04)。 */
function dispelMissText(c: Combatant): string {
  const def = c.monsterId ? MONSTERS_BY_ID[c.monsterId] : undefined;
  const next = upcomingStep(def, c);
  const buff = next?.move === 'debuff' && c.pattern?.told ? def?.debuffs?.[next.index ?? 0] : undefined;
  if (buff && (buff.target === 'self' || buff.target === 'allies') && BUFF_IDS.has(buff.status)) return `しかし ${c.name}の ${buff.name}は まだ 出ていない!`;
  return `しかし ${c.name}には なにも おこらなかった!`;
}

/** とくぎの MP の倍率 (回復のとくぎの半分)。 */
export const SUPPORT_MP_FACTOR: Readonly<Record<string, number>> = Object.fromEntries(Object.keys(SUPPORT_SKILLS).map((id) => [id, 0.5]));

const has = (c: Combatant, id: StatusId) => (c.statuses ?? []).some((s) => s.id === id);
/** 行動順の乱数の幅 (battle-turn-multi の agi + rng × 20)。 */
const ORDER_SPREAD = 20;

/** 補助を使う目安: 群れの数と、敵の残り HP の合計が味方の最大 HP の合計の何倍以上か (短い戦いでは 1 手を使うほうが損)。 */
export const SUPPORT_AI = { strongHpRatio: 1, groupSize: 2 };

/** 補助を使う目安 (D-SUPPORT-002。効きめは戦いのおわりまで続くので、長い戦いなら 1 手を使う価値がある):
 *  ストーリーの戦い (ボス) か、敵が SUPPORT_AI.groupSize 体以上 (群れ) か、敵の残り HP が味方の最大 HP の合計の strongHpRatio 倍以上。 */
export function isSupportWorth(enemies: readonly Combatant[], allies: readonly Combatant[], story: boolean): boolean {
  return story || enemies.length >= SUPPORT_AI.groupSize || enemies.reduce((n, e) => n + Math.max(0, e.hp), 0) >= allies.reduce((n, a) => n + a.maxHp, 0) * SUPPORT_AI.strongHpRatio;
}

/** うちけし を使うか: 生きている敵に、消せる強化か ため がある。 */
export function wantsDispel(livingEnemies: readonly Combatant[]): boolean {
  return livingEnemies.some((e) => hasCancellable(e, 'buffs'));
}

/**
 * 仲間が使う 補助の じゅもん (使わないなら null)。allow が true の状態で、まだ効いていない相手にだけ使う (1 戦に 1 回。消されたら かけなおす)。
 * うちけし は、敵に消せる強化か ため があるときに (allow にかかわらず)。
 * 番号は「生きている味方／生きている敵の何番目か」(allyAutoAction と同じ数え方)。
 * 味方 1 人へは 主人公 (倒れたら負け) を先に、敵 1 体へは HP のいちばん多い敵に。味方みんなへは半分以上に効いていないとき。
 */
export function supportPick(
  skills: readonly { kind: string }[],
  canCast: (kind: string) => boolean,
  allow: (status: StatusId) => boolean,
  livingAllies: readonly Combatant[],
  livingEnemies: readonly Combatant[],
): { skillIndex: number; targetIndex: number } | null {
  for (let i = 0; i < skills.length; i++) {
    const kind = skills[i]!.kind;
    const e = SUPPORT_SKILLS[kind]?.effects[0];
    if (e?.kind === 'cleanse' && canCast(kind) && wantsDispel(livingEnemies)) return { skillIndex: i, targetIndex: 0 };
    if (e?.kind !== 'status' || !allow(e.status) || !canCast(kind)) continue;
    if (e.target === 'allAllies' && livingAllies.filter((a) => !has(a, e.status)).length * 2 >= livingAllies.length) return { skillIndex: i, targetIndex: 0 };
    const mag = e.magnitude ?? 1;
    // 素早さは、かければ 先に動ける見こみがある相手にだけ (行動順の乱数の幅 ORDER_SPREAD の内に入る)。
    const fastestFoe = Math.max(0, ...livingEnemies.map(orderAgi));
    const slowestMate = Math.min(...livingAllies.map(orderAgi));
    const worth = (c: Combatant, side: 'ally' | 'enemy') =>
      !has(c, e.status) && (e.status === 'agiUp' ? side === 'ally' && orderAgi(c) < fastestFoe && orderAgi(c) * mag + ORDER_SPREAD > fastestFoe
        : e.status === 'agiDown' ? side === 'enemy' && orderAgi(c) > slowestMate && orderAgi(c) * mag < slowestMate + ORDER_SPREAD : true);
    if (e.target === 'allEnemies' && livingEnemies.some((x) => worth(x, 'enemy'))) return { skillIndex: i, targetIndex: 0 };
    if (e.target === 'oneAlly') {
      const t = livingAllies.findIndex((a) => worth(a, 'ally'));
      if (t >= 0) return { skillIndex: i, targetIndex: t };
    }
    if (e.target === 'enemy') {
      const open = livingEnemies.filter((x) => worth(x, 'enemy'));
      if (open.length) return { skillIndex: i, targetIndex: livingEnemies.indexOf(open.reduce((a, b) => (b.hp > a.hp ? b : a))) };
    }
  }
  return null;
}
