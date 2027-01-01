/**
 * 同じ戦闘の中で敵が次の姿になる (D-FINALE-LENGTH-001)。
 *
 * ストーリー戦の `next` が残っていれば、敵を倒しても決着にせず、次の敵に入れ替えて続ける。
 * 味方の HP・MP・状態・倒れた仲間・どうぐはそのまま。決着とほうびは最後の姿を倒したときの 1 回だけで、
 * 途中で負ければ最初の姿からやり直す。
 */
import { BATTLE_TUNING } from './battle-tuning.js';
import { createRng } from './battle-rng.js';
import { MONSTERS_BY_ID, monsterCombatant } from './battle-monsters.js';
import { withCharacterNames } from './character-data.js';
import type { BattleState, TurnEvent } from './battle-state.js';

/** 敵を倒したターンの終わりに呼ぶ。次の姿に入れ替えたら true (戦闘は続く)。 */
export function enterNextPhase(state: BattleState, events: TurnEvent[]): boolean {
  const [id, ...rest] = state.story?.next ?? [];
  const def = id ? MONSTERS_BY_ID[id] : undefined;
  if (!def) return false;
  const lines = (def.transformLines ?? []).map(withCharacterNames);
  const after = lines.pop();
  const change = lines.pop();
  // 姿が変わる前の行は、入れ替える前に積む (行ごとの HP が前の姿のまま記録される)。
  lines.forEach((text, i) => events.push({ actor: 'monster', text, transform: i === 0 ? 'quiet' : 'rise' }));
  const foe = monsterCombatant(def, BATTLE_TUNING.monsterVitalsVariance, createRng((state.seed ^ 0x7d1e5 ^ Math.imul(rest.length + 1, 0x9e3779b1)) >>> 0));
  state.monster = foe;
  state.monsterId = def.id;
  if (state.enemies) state.enemies.splice(0, state.enemies.length, foe); // HP の記録 (hpRecordingEvents) が同じ配列を見ている
  const { next: _next, ...story } = state.story!;
  state.story = rest.length ? { ...story, next: rest } : story;
  if (change && after) {
    events.push({ actor: 'monster', text: change, nextPhase: true, transform: 'change' }, { actor: 'monster', text: after, transform: 'done' });
    return true;
  }
  events.push({ actor: 'monster', text: withCharacterNames(def.intro ?? '') || `${foe.name}があらわれた!`, nextPhase: true });
  return true;
}
