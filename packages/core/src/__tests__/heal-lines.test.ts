/** 回復のとくぎの行 (D-HEALLINE-001): 使った人が 1 回だけ名乗り、回復は 1 人 1 行。 */
import { describe, expect, it } from 'vitest';
import { SKILLS, playerCombatant, resolveTurnMulti, runSkillMulti, startBattle, type BattleState, type Combatant } from '../index.js';
import { hpRecordingEvents } from '../battle-state.js';
import { doAttack, doMagic } from '../battle-attack.js';

const who = (name: string, hp: number): Combatant => ({ ...playerCombatant('miko', 20, 1, name), hp });
function use(id: string, name: string, allies: Combatant[], by = 0, events = hpRecordingEvents(() => ({ allies, enemies: [] })), allyIndex = 0) {
  const user = allies[by]!;
  runSkillMulti(SKILLS[id]!, user, { allies, enemies: [] }, (defender) => ({ attacker: user, defender, rng: () => 0.5, events, skillName: name, actorSide: 'player', engine: { doAttack, doMagic } }),
    { allyIndex, label: name, events, actor: 'player' });
  return events;
}
const shape = (events: readonly { text: string }[]) => events.map((e) => e.text.replace(/\d+/g, 'N'));

describe('回復のとくぎの行 (D-HEALLINE-001)', () => {
  it('全体の回復は、使った人が 1 回名乗り、1 人 1 行。その行で HP が増える', () => {
    const allies = [who('ゆうしゃ', 1), who('アル', 1), who('ベル', 1)];
    const e = use('miko-heal-kagura', '癒し神楽', allies, 1);
    expect(shape(e)).toEqual(['アルの癒し神楽!', 'ゆうしゃのHPがN回復。', 'アルのHPがN回復。', 'ベルのHPがN回復。']);
    expect(e[2]!.hp!.allies![1]).toBe(allies[1]!.hp);
    expect(e[2]!.hp!.allies![2]).toBe(1); // まだ ベル は増えない
    expect(e.map((x) => [!!x.fx?.cast, x.fx?.to.i])).toEqual([[true, 0], [false, 0], [false, 1], [false, 2]]);
  });
  it('味方 1 人・生き返らせる・MP を戻すとくぎも、使った人が名乗る', () => {
    expect(shape(use('paladin-heal', '聖光の癒し', [who('ゆうしゃ', 9), who('アル', 1)], 0, undefined, 1))).toEqual(['ゆうしゃの聖光の癒し!', 'アルのHPがN回復。']);
    expect(shape(use('revive-prayer', '目覚めの祈り', [who('ゆうしゃ', 9), who('アル', 0)]))).toEqual(['ゆうしゃの目覚めの祈り!', 'アルが いきかえった!']);
    const mp = Object.values(SKILLS).find((d) => d.effects[0]?.kind === 'restoreMp')!;
    expect(shape(use(mp.id, 'ひとやすみ', [who('ゆうしゃ', 1)])).slice(0, 2)).toEqual(['ゆうしゃのひとやすみ!', 'ゆうしゃのMPがN回復。']);
  });
  it('同じターンに 2 人が同じとくぎを使ったら、それぞれ名乗る', () => {
    const allies = [who('ゆうしゃ', 1), who('アル', 1)];
    const e = use('miko-heal-bell', '癒しの鈴', allies, 0);
    use('miko-heal-bell', '癒しの鈴', allies, 1, e);
    expect(shape(e).filter((t) => t.includes('癒しの鈴'))).toEqual(['ゆうしゃの癒しの鈴!', 'アルの癒しの鈴!']);
  });
  it('構えの技は 1 回だけ (ターン頭の「構え!」のほかに名乗らない)', () => {
    const base = startBattle('warrior', 20, 20, 'ゆうしゃ', 1, 3, 0);
    const i = base.playerSkills.findIndex((k) => SKILLS[k.kind]?.parry);
    const kit = i >= 0 ? base : { ...base, playerSkills: [{ name: '見切り', kind: 'parry' }] } as BattleState;
    const sk = kit.playerSkills[Math.max(0, i)]!;
    const next = resolveTurnMulti({ ...kit, allies: [kit.player], enemies: [kit.monster] }, 'skill', 7, Math.max(0, i));
    expect(next.lastEvents.filter((x) => x.text.includes(sk.name))).toHaveLength(1);
  });
});
