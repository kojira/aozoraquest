/**
 * マルチ戦闘のターン解決 (resolveTurnMulti)。
 * (battle.ts から責務ごとに分割。公開 API は battle.ts から再エクスポート)
 */

import { fxFirst } from './battle-fx.js';
import { SKILLS, runSkillMulti } from './skills.js';
import { downed, resolveTargets, type CombatSides } from './combat-target.js';
import { STATUS_REGISTRY, applyBeforeAct, orderAgi, tickStatuses } from './statuses.js';
import { BATTLE_TUNING } from './battle-tuning.js';
import { createRng, turnRng } from './battle-rng.js';
import { skillBlockedText, skillMpCostOf, skillsForJob, mpTraitFires } from './battle-job-skills.js';
import { type Combatant } from './battle-combatant.js';
import { MONSTERS_BY_ID, monsterHealAmount } from './battle-monsters.js';
import { type AllyOrder, type Command, type TurnEvent, type BattleState, combatSides, hpRecordingEvents, pushStoryBattleLines } from './battle-state.js';
import { withCharacterNames } from './character-data.js';
import { enterNextPhase } from './battle-next-phase.js';
import { doAttack, doMagic } from './battle-attack.js';
import { monsterCommand } from './battle-monster-ai.js';
import { castMonsterSpell, chargeMpCost, pickDebuff, releaseMonsterCharge, useMonsterDebuff } from './battle-monster-moves.js';
import { canUseBattleItem, itemTargetsOneAlly, missingBattleItemText, skillTargetsOneAlly, useBattleItem } from './battle-items.js';
import { allyAutoAction } from './battle-party.js';
import { itemHealAmount, itemTargetsDownAlly, skillTargetsDownAlly } from './revive.js';
import { actsLast, patternAct, patternEndOfTurn } from './battle-boss-pattern.js';
import { pickMonsterCancel, useMonsterCancel } from './cancel-statuses.js';
import { runSelfDestruct } from './battle-self-destruct.js';
import { watchHeals } from './bond.js';
import { outOfStockText, pinAllyOrders, runAllyOrder } from './battle-ally-orders.js';

/** Combatant を 1 ターン分コピー (guarding リセット・statuses は deep copy)。 */
function copyCombatant(c: Combatant): Combatant {
  return { ...c, guarding: false, ...(c.statuses ? { statuses: c.statuses.map((s) => ({ ...s })) } : {}) };
}

/** 生存者からランダムに 1 体 (全滅なら undefined)。 */
function randomLiving(arr: readonly Combatant[], rng: () => number): Combatant | undefined {
  const living = arr.filter((c) => c.hp > 0);
  return living.length ? living[Math.floor(rng() * living.length)] : undefined;
}

/** マルチ戦闘での敵1体の行動 (#453)。1v1 の monster act と同じ ability (charger/healer/caster) を、
 *  敵個体の monsterId で引いて実行する。ターゲットはランダムな生存味方 (挑発/かばうは後続)。
 *  flee は群れでは通常攻撃に退避する。敵が 1 体だけなら (仲間がいても) 1 人戦と同じく逃げて終わる。 */
function multiEnemyAct(enemy: Combatant, allies: Combatant[], enemies: Combatant[], state: BattleState, rng: () => number, events: TurnEvent[]): void {
  const t = BATTLE_TUNING;
  const def = MONSTERS_BY_ID[enemy.monsterId ?? state.monsterId];
  // ため中なら宣言どおり強攻撃を解放 (mCommand は無視)。
  const to = { allies, one: () => randomLiving(allies, rng) };
  if (enemy.charging) {
    releaseMonsterCharge(enemy, def, to, rng, events);
    return;
  }
  if (def?.patternSets?.length) { patternAct(enemy, def, allies, rng, events, enemies); return; }
  const action = monsterCommand(enemy, state, rng);
  // 選ぶときは直前の手 (lastAoe) を見る。選んだら下ろし、この手番の技が全体なら技の側で立て直す。
  const debuff = action === 'debuff' ? pickDebuff(def, enemy, allies, enemies) : undefined;
  const cancel = action === 'cancel' ? pickMonsterCancel(def, enemy, allies, enemies) : undefined;
  enemy.lastAoe = false;
  if (action === 'flee' && enemies.length === 1) {
    state.outcome = 'monster-fled';
    events.push({ actor: 'monster', text: `${enemy.name}は逃げだした!` });
    return;
  }
  if (action === 'guard') {
    enemy.guarding = true; // 被ダメ軽減の宣言 (turn 頭で全体リセット済み)
    return;
  }
  if (action === 'charge') {
    enemy.mp = Math.max(0, enemy.mp - chargeMpCost(def));
    enemy.charging = true;
    events.push({ actor: 'monster', text: `${enemy.name}は力をためている…!` });
    return;
  }
  if (action === 'heal') {
    enemy.mp = Math.max(0, enemy.mp - t.monsterHealMpCost);
    const healed = monsterHealAmount(def, enemy.maxHp);
    const before = enemy.hp;
    enemy.hp = Math.min(enemy.maxHp, enemy.hp + healed);
    events.push({ actor: 'monster', text: `${enemy.name}は${def?.healName ?? 'きずをいやす'}! HPが${enemy.hp - before}回復。` });
    fxFirst(events, events.length - 1, { kind: 'heal' }, enemy, enemy);
    return;
  }
  if (action === 'cast' && def?.spell) {
    castMonsterSpell(enemy, def, to, rng, events);
    return;
  }
  if (action === 'selfDestruct') {
    runSelfDestruct(enemy, def, allies, rng, events);
    if (allies[0]!.hp <= 0) state.outcome = 'lose'; // 主人公がまきこまれて倒れたら負け
    return;
  }
  if (debuff) {
    useMonsterDebuff(enemy, debuff, allies, rng, events, enemies);
    return;
  }
  if (cancel) {
    useMonsterCancel(enemy, cancel, allies, events, enemies);
    return;
  }
  // attack / flee (集団戦は通常攻撃に退避) / spell 未定義の cast。
  const target = randomLiving(allies, rng);
  if (target) doAttack(enemy, target, rng, events, 'monster');
}

/** 仲間 (job を持つ味方) の行動。手は allyAutoAction が決める (D-PARTY-001)。 */
function partyMemberAct(actor: Combatant, index: number, state: BattleState, sides: CombatSides, rng: () => number, events: TurnEvent[], turnSeed?: number): void {
  const a = allyAutoAction(state, index, turnSeed, state.allyModes?.[index]);
  const skills = skillsForJob(actor.job!.archetype, actor.job!.level);
  const skill = skills[a.skillIndex];
  const def = skill ? SKILLS[skill.kind] : undefined;
  const cost = skillMpCostOf(actor, skill?.kind);
  if (a.command === 'skill' && skill && def && actor.mp >= cost) {
    actor.mp -= cost;
    if (def.parry) {
      actor.parrying = true;
      events.push({ actor: 'player', text: `${actor.name}は${skill.name}の構え!` });
      fxFirst(events, events.length - 1, { kind: 'stance', skill: skill.kind }, actor, actor);
      return;
    }
    runSkillMulti(
      def,
      actor,
      sides,
      (defender) => ({ attacker: actor, defender, rng, events, skillName: skill.name, actorSide: 'player', engine: { doAttack, doMagic } }),
      { targetIndex: a.targetIndex, label: skill.name, events, actor: 'player' },
    );
    return;
  }
  if (a.command === 'guard') {
    actor.guarding = true;
    events.push({ actor: 'player', text: `${actor.name}はぼうぎょのかまえ!` });
    return;
  }
  const target = resolveTargets(actor, 'oneEnemy', sides, { targetIndex: a.targetIndex })[0];
  if (target) doAttack(actor, target, rng, events, 'player', actor.weaponElement ? { element: actor.weaponElement } : {}); // 武器の属性 (D-ELEM-001・仲間の装備 D-PARTY-004)
}

/**
 * マルチ戦闘のターン解決 (#453 / docs/25 §14.8)。**allies[] vs enemies[]** を全員 agi+乱数で
 * 並べ、順に行動させる。ソロ用 resolveTurn とは**別経路** (1v1 は一切変更しない)。
 *
 * 現ブロックの AI: プレイヤーは command + skillIndex + targetIndex、仲間 (job あり) は allyAutoAction、
 * 召喚など job の無い味方はランダムな敵へ通常攻撃、敵は個体ごとの ability (charger/healer/caster) でランダムな味方へ行動 (#453。挑発/かばう・
 * 味方 autoBattle は後続)。
 */
export function resolveTurnMulti(
  prev: BattleState,
  command: Command,
  turnSeed?: number,
  skillIndex = 0,
  targetIndex = 0,
  itemId?: string,
  /** めいれい の仲間の手 (allies と同じ並び。無い仲間は おまかせ／さくせん。D-PARTY-004)。 */
  allyOrders?: ReadonlyArray<AllyOrder | undefined>,
): BattleState {
  if (prev.outcome !== 'ongoing') return prev;
  const t = BATTLE_TUNING;
  // combatSides を単一窓口に (ソロ退避のロジックを二重実装しない)。各体は 1 ターン分 deep copy。
  const prevSides = combatSides(prev);
  const allies = prevSides.allies.map(copyCombatant);
  const enemies = prevSides.enemies.map(copyCombatant);
  const state: BattleState = { ...prev, turn: prev.turn + 1, allies, enemies, player: allies[0]!, monster: enemies[0]!, lastEvents: [] };
  const sides: CombatSides = { allies, enemies };
  const player = allies[0]!;
  // ぼうぎょは 1 ターン限り: copyCombatant が guarding:false でコピーするので、このターンの宣言/AI で立て直す。
  const isAlly = (c: Combatant) => allies.includes(c);
  const events = hpRecordingEvents(() => sides); // 各イベント直後の HP を記録 (#764)
  const rng = turnSeed === undefined ? turnRng(state.seed, state.turn) : createRng(turnSeed >>> 0);

  const skills = state.playerSkills ?? [state.playerSkill];
  const selectedSkill = skills[skillIndex] ?? skills[0] ?? state.playerSkill;

  // ── コマンド実効化 (ソロと同じ防御的措置) ──
  let cmd: Command = command;
  const skillCost = skillMpCostOf(player, selectedSkill.kind); // 発明家/巫女の MP 割引・とくぎの倍率を反映
  if (command === 'skill' && skills.length === 0) {
    cmd = 'attack'; // とくぎを持たない (見習い。D-DIAG-GATE-001)。署名の欄 playerSkill は使わない
  } else if (command === 'skill' && player.mp < skillCost) {
    events.push({ actor: 'player', text: skillBlockedText(player) });
    cmd = 'attack';
  } else if (command === 'herb' && state.herbs <= 0) {
    events.push({ actor: 'player', text: 'やくそうを持っていない!' });
    cmd = 'attack';
  } else if (command === 'tonic' && state.tonics <= 0) {
    events.push({ actor: 'player', text: 'そらのしずくを持っていない!' });
    cmd = 'attack';
  } else if (command === 'item' && !canUseBattleItem(state, itemId)) {
    events.push({ actor: 'player', text: missingBattleItemText(itemId) });
    cmd = 'attack';
  }
  if (cmd === 'skill') player.mp -= skillCost;

  // 防御宣言 (行動順に依存しない)
  if (cmd === 'guard') {
    player.guarding = true;
    player.focus = 2;
    if (state.mpGuardGain > 0 && mpTraitFires(state.mpTraitChance, rng)) {
      player.mp = Math.min(player.maxMp, player.mp + state.mpGuardGain);
      events.push({ actor: 'player', text: `${player.name}はぼうぎょして息を整えた。MPが${state.mpGuardGain}回復。` });
    } else {
      events.push({ actor: 'player', text: `${player.name}はぼうぎょのかまえ!` });
    }
  }
  if (cmd === 'skill' && SKILLS[selectedSkill.kind]?.parry) {
    player.parrying = true;
    events.push({ actor: 'player', text: `${player.name}は${selectedSkill.name}の構え!` });
    fxFirst(events, events.length - 1, { kind: 'stance', skill: selectedSkill.kind }, player, player);
  }

  // にげる (味方全員で離脱)
  if (cmd === 'flee') {
    const fastestFoe = Math.max(...enemies.filter((e) => e.hp > 0).map((e) => e.agi), 0);
    const chance = Math.min(t.fleeMax, Math.max(t.fleeMin, t.fleeBase + (player.agi - fastestFoe) * t.fleeAgiScale));
    if (rng() < chance) {
      state.outcome = 'fled';
      events.push({ actor: 'player', text: `${player.name}たちはうまく逃げ切った!` });
      state.lastEvents = [...events];
      return state;
    }
    events.push({ actor: 'player', text: 'にげられない! 回り込まれてしまった!' });
  }

  // 行動順: 全参加者を agi + 乱数で並べる (playerFirst 撤廃)
  const order = [...allies, ...enemies]
    .filter((c) => c.hp > 0)
    .map((c) => ({ c, roll: orderAgi(c) + rng() * 20 })) // 素早さの状態も効く (D-SUPPORT-001)
    .sort((a, b) => b.roll - a.roll)
    .map((x) => x.c);
  order.sort((a, b) => Number(!isAlly(a) && actsLast(MONSTERS_BY_ID[a.monsterId ?? state.monsterId], a)) - Number(!isAlly(b) && actsLast(MONSTERS_BY_ID[b.monsterId ?? state.monsterId], b)));

  // 主人公が倒れたら負け (D-PARTY-001)。コマンドとやくそうを持つのは主人公だけなので、仲間だけ残っても続けない。
  // 台本負け (scripted) は仲間まで全員倒れて決着する (主人公だけ倒れても仲間は戦い続ける。D-HOMURA-SHOW-001)。
  const heroDown = () => (state.story?.scripted ? allies.every((a) => a.hp <= 0) : player.hp <= 0);
  const partyDown = heroDown;
  const enemiesDown = () => enemies.every((e) => e.hp <= 0);
  // 主人公のねらう敵は、ターンの頭 (コマンドを選んだとき) に生きていた敵の targetIndex 番目。
  // 先に動いた仲間がほかの敵を倒すと「生きている敵の何番目か」がずれるので、動く時点の番号へ数えなおす。
  // その敵がもう倒れていれば、生きている先頭の敵 (0)。
  const chosenFoe = enemies.filter((e) => e.hp > 0)[targetIndex];
  const heroTargetIndex = () => Math.max(0, enemies.filter((e) => e.hp > 0).indexOf(chosenFoe!));
  // 味方をねらう手 (やくそう・しずく・味方 1 人のとくぎ/どうぐ。D-PARTY-003) では targetIndex は「生きている味方の何番目か」。
  // 敵と同じく、ターンの頭に生きていた味方を覚えておき、動く時点の番号へ数えなおす。先に倒れていたら主人公 (0)。
  const aimsAlly = cmd === 'herb' || cmd === 'tonic' || (cmd === 'skill' && skillTargetsOneAlly(selectedSkill.kind)) || (cmd === 'item' && itemTargetsOneAlly(itemId!));
  const chosenAlly = aimsAlly ? allies.filter((a) => a.hp > 0)[targetIndex] : undefined;
  const heroAllyIndex = () => Math.max(0, allies.filter((a) => a.hp > 0).indexOf(chosenAlly!));
  const heroAlly = () => allies.filter((a) => a.hp > 0)[heroAllyIndex()] ?? player;
  // 生き返らせる手 (D-REVIVE-001) では targetIndex は「倒れた味方の何番目か」。先に起きていたら、まだ倒れている先頭。
  const aimsDown = (cmd === 'skill' && skillTargetsDownAlly(selectedSkill.kind)) || (cmd === 'item' && itemTargetsDownAlly(itemId!));
  const chosenDown = aimsDown ? downed(allies)[targetIndex] : undefined;
  const heroPickIndex = () => (aimsDown ? Math.max(0, downed(allies).indexOf(chosenDown!)) : heroAllyIndex());

  const pinned = pinAllyOrders(allies, enemies, allyOrders);
  // めいれい の ぼうぎょ・見切り も主人公と同じくターンの頭で構える (行動順によらず大技に間にあう)。
  allies.forEach((a, i) => { const o = pinned[i]?.order; if (!o || !a.job || a.hp <= 0) return;
    if (o.command === 'guard') a.guarding = true;
    else if (o.command === 'skill') { const k = skillsForJob(a.job.archetype, a.job.level)[o.skillIndex]; if (k && SKILLS[k.kind]?.parry && a.mp >= skillMpCostOf(a)) a.parrying = true; } });

  for (const actor of order) {
    if (state.outcome !== 'ongoing' || heroDown() || enemiesDown()) break;
    if (actor.hp <= 0) continue; // このターン中に倒された
    const side: 'player' | 'monster' = isAlly(actor) ? 'player' : 'monster';
    if (applyBeforeAct(actor, { rng, events, actor: side })) continue; // 行動不能
    const consumed = (actor.statuses ?? []).filter((s) => STATUS_REGISTRY[s.id]?.clearOnAct);
    const healed = isAlly(actor) ? watchHeals(state, allies, actor) : undefined; // きずなの回復 (D-PARTY-004)

    if (actor === player) {
      // 在庫は主人公と めいれい の仲間が行動順に使う。先に仲間が使い切っていたら たたかう (D-PARTY-004)。
      const gone = cmd === 'herb' || cmd === 'tonic' || cmd === 'item' ? outOfStockText(state, cmd, itemId) : null;
      if (gone) { events.push({ actor: 'player', text: gone }); cmd = 'attack'; }
      if (cmd === 'attack') {
        const target = resolveTargets(player, 'oneEnemy', sides, { targetIndex: heroTargetIndex() })[0];
        if (target) {
          doAttack(player, target, rng, events, 'player', player.weaponElement ? { element: player.weaponElement } : {}); // 武器の属性 (D-ELEM-001)
          if (state.mpAttackGain > 0 && mpTraitFires(state.mpTraitChance, rng)) player.mp = Math.min(player.maxMp, player.mp + state.mpAttackGain);
        }
      } else if (cmd === 'skill') {
        const def = SKILLS[selectedSkill.kind];
        if (def) {
          runSkillMulti(
            def,
            player,
            sides,
            (defender) => ({ attacker: player, defender, rng, events, skillName: selectedSkill.name, actorSide: 'player', engine: { doAttack, doMagic } }),
            { targetIndex: heroTargetIndex(), allyIndex: heroPickIndex(), label: selectedSkill.name, events, actor: 'player' },
          );
        }
      } else if (cmd === 'herb') {
        const to = heroAlly();
        const heal = itemHealAmount('herb', { luk: player.luk, rng });
        to.hp = Math.min(to.maxHp, to.hp + heal);
        state.herbs -= 1;
        state.herbsUsed += 1;
        const whose = to === player ? '' : `${to.name}の`;
        events.push({ actor: 'player', text: `${player.name}はやくそうを使った! ${whose}HPが${heal}回復。` });
        fxFirst(events, events.length - 1, { kind: 'heal' }, to, player);
      } else if (cmd === 'tonic') {
        const to = heroAlly();
        const gain = Math.round(to.maxMp * t.tonicMpRatio);
        to.mp = Math.min(to.maxMp, to.mp + gain);
        state.tonics -= 1;
        state.tonicsUsed += 1;
        const text = to === player ? `${player.name}はそらのしずくを飲んだ! MPが${gain}回復。` : `${player.name}は${to.name}に そらのしずくを飲ませた! MPが${gain}回復。`;
        events.push({ actor: 'player', text });
        fxFirst(events, events.length - 1, { kind: 'mp' }, to, player);
      } else if (cmd === 'item') {
        useBattleItem(state, itemId!, sides, heroTargetIndex(), rng, events, heroPickIndex());
      }
      // guard / flee 失敗はこのターン行動なし
    } else if (isAlly(actor) && actor.job && pinned[allies.indexOf(actor)]) {
      runAllyOrder(actor, pinned[allies.indexOf(actor)]!, state, sides, rng, events);
    } else if (isAlly(actor) && actor.job) {
      partyMemberAct(actor, allies.indexOf(actor), state, sides, rng, events, turnSeed);
    } else if (isAlly(actor)) {
      // 召喚など job の無い味方: ランダムな敵へ通常攻撃
      const target = randomLiving(enemies, rng);
      if (target) doAttack(actor, target, rng, events, 'player');
    } else {
      // 敵: 個体ごとの ability (charger/healer/caster) で行動 (#453)。
      multiEnemyAct(actor, allies, enemies, state, rng, events);
    }

    healed?.();
    if (consumed.length && actor.statuses) actor.statuses = actor.statuses.filter((s) => !consumed.includes(s));
  }

  // ターン終了処理 (毒等)
  if (state.outcome === 'ongoing') {
    for (const c of [...allies, ...enemies]) {
      tickStatuses(c, { rng, events, actor: isAlly(c) ? 'player' : 'monster' });
    }
    for (const e of enemies) { const d = MONSTERS_BY_ID[e.monsterId ?? state.monsterId]; if (d?.patternSets?.length) patternEndOfTurn(e, d, rng, events); }
    if (!partyDown()) pushStoryBattleLines(state, events, withCharacterNames);
  }
  // 見切り/余韻の後始末
  for (const c of [...allies, ...enemies]) c.parrying = false;
  player.focus = Math.max(0, player.focus - 1);

  // 勝敗判定
  if (state.outcome !== 'ongoing') {
    /* fled 等: 確定済み */
  } else if (enemiesDown()) {
    // 次の姿が残っていれば続く。相討ちは勝ちだが、次の姿とは戦えないので負け (D-FINALE-LENGTH-001)。
    if (state.story?.next?.length && heroDown()) state.outcome = 'lose';
    else if (!enterNextPhase(state, events)) state.outcome = 'win';
  } else if (heroDown()) {
    state.outcome = 'lose';
  }

  state.player = allies[0]!;
  state.monster = enemies[0]!;
  state.lastEvents = [...events];
  return state;
}
