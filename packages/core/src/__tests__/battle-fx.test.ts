import { describe, expect, it } from 'vitest';
import { SKILLS, playerCombatant, resolveTurnMulti, skillsForJob, startBattle, type Archetype, type BattleState, type Combatant, type TurnEvent } from '../index.js';
import { hpRecordingEvents } from '../battle-state.js';
import { runSkillMulti } from '../skills.js';
import { doAttack, doMagic } from '../battle-attack.js';
import { castMonsterSpell, releaseMonsterCharge, useMonsterDebuff } from '../battle-monster-moves.js';
import { useMonsterCancel } from '../cancel-statuses.js';
import { runSelfDestruct } from '../battle-self-destruct.js';
import { patternAct } from '../battle-boss-pattern.js';
import { useBattleItem } from '../battle-items.js';
import { type MonsterDef } from '../battle-monsters.js';

// D-SKILLFX-001: 画面がエフェクトを選ぶための「どの技が、だれに当たったか」。
const strong = (name: string, over: Partial<Combatant> = {}): Combatant => ({ ...playerCombatant('warrior', 20, 1, name), hp: 900, maxHp: 999, mp: 500, maxMp: 500, passives: [], ...over });
function field() {
  const allies = [strong('ゆうしゃ'), strong('ミオ'), strong('ソラ')];
  const enemies = [strong('スライム'), strong('スライム'), strong('コウモリ')]; // 同じ名前の敵がいても、位置で見分ける
  const sides = { allies, enemies };
  return { ...sides, sides, events: hpRecordingEvents(() => sides) };
}
const half = () => 0.5;
function cast(id: string, f: ReturnType<typeof field>, opts: { targetIndex?: number; allyIndex?: number } = {}, rng = half): TurnEvent[] {
  runSkillMulti(SKILLS[id]!, f.allies[0]!, f.sides, (defender) => ({ attacker: f.allies[0]!, defender, rng, events: f.events, skillName: 'わざ', actorSide: 'player', engine: { doAttack, doMagic } }),
    { ...opts, label: 'わざ', events: f.events, actor: 'player' });
  return f.events;
}
const at = (events: readonly TurnEvent[]) => events.filter((e) => e.fx && !e.fx.cast).map((e) => `${e.fx!.kind}>${e.fx!.to.side}${e.fx!.to.i}`);

describe('とくぎの行に fx が付く', () => {
  it('どのとくぎも、技の行に自分の id が付く (構えの技は resolveTurn が付ける)', () => {
    for (const def of Object.values(SKILLS)) {
      if (def.parry) continue;
      const f = field();
      for (const c of [...f.allies, ...f.enemies]) c.statuses = [{ id: 'atkUp', turns: 3 }, { id: 'atkDown', turns: 3 }];
      if (def.effects.some((e) => e.kind === 'heal' && e.target === 'oneDownAlly')) f.allies[1]!.hp = 0;
      const first = cast(def.id, f)[0]!;
      expect(first.fx, def.id).toMatchObject({ skill: def.id, by: { side: 'ally', i: 0 } });
    }
  });
  it('選んだ敵の位置に付き、同じ名前の敵と取り違えない。属性も付く', () => {
    const e = cast('mage-flame', field(), { targetIndex: 1 });
    expect(e[0]!.fx).toEqual({ kind: 'magic', skill: 'mage-flame', element: 'fire', to: { side: 'enemy', i: 1 }, by: { side: 'ally', i: 0 } });
  });
  it('全体の技は全員の行に付く', () => {
    expect(at(cast('miko-wind-dance', field()))).toEqual(['magic>enemy0', 'magic>enemy1', 'magic>enemy2']);
    expect(at(cast('miko-heal-bell', field()))).toEqual(['heal>ally0', 'heal>ally1', 'heal>ally2']);
  });
  it('強化だけの技は、名乗りの行 (cast) と、付いた行の両方', () => {
    const e = cast('captain-defense', field());
    expect(e[0]!.fx).toMatchObject({ kind: 'status', status: 'defUp', cast: true });
    expect(at(e)).toEqual(['status>ally0', 'status>ally1', 'status>ally2']);
  });
  it('連続攻撃は 1 発ごとに付く。かわされたら miss', () => {
    expect(at(cast('warrior-thrust', field()))).toEqual(['damage>enemy0', 'damage>enemy0']);
    const f = field();
    f.enemies[0]!.agi = 9999;
    expect(cast('warrior-thrust', f, {}, () => 0)[0]!.fx).toMatchObject({ kind: 'damage', miss: true });
  });
  it('反撃の行には、とくぎの fx を付けない', () => {
    const f = field();
    f.enemies[0]!.parrying = true;
    const counter = cast('warrior-fullslash', f).find((e) => e.actor === 'monster')!;
    expect(counter.text).toContain('はんげき');
    expect(counter.fx).toBeUndefined();
  });
  it('反撃のとげが刺さった行には、敵の大技の fx を付けない', () => {
    const f = field();
    f.allies[0]!.parrying = true;
    f.enemies[0]!.statuses = [{ id: 'thorns', turns: 3 }];
    releaseMonsterCharge(f.enemies[0]!, undefined, { allies: f.allies, one: () => f.allies[0] }, half, f.events);
    expect(f.events.find((e) => e.text.includes('とげに'))).toMatchObject({ actor: 'monster' });
    expect(at(f.events)).toEqual(['damage>ally0']);
  });
  it('確率の状態が全員に外れても、技を出す行には付く', () => {
    const e = cast('poet-bind', field(), { targetIndex: 2 }, () => 0.99);
    expect(e).toHaveLength(1);
    expect(e[0]!.fx).toMatchObject({ skill: 'poet-bind', cast: true, to: { side: 'enemy', i: 2 } });
  });
  it('うちけし: 消えた敵だけに当たり、何も無い敵は miss', () => {
    const f = field();
    f.enemies[1]!.statuses = [{ id: 'atkUp', turns: 3 }];
    expect(cast('support-dispel-all', f).filter((e) => e.fx && !e.fx.cast).map((e) => !!e.fx!.miss)).toEqual([true, false, true]);
  });
  it('状態異常が乗った行には、その状態が付く', () => {
    const e = cast('ninja-poison-hand', field());
    expect(e.some((x) => x.fx?.kind === 'status' && x.fx.status === 'poison' && x.fx.to.side === 'enemy')).toBe(true);
  });
});

describe('敵の技・どうぐ・構え', () => {
  const def = (over: Partial<MonsterDef>) => over as MonsterDef;
  it('敵の呪文・大技・弱体・打ち消し・自爆', () => {
    const f = field();
    const foe = f.enemies[1]!;
    const to = { allies: f.allies, one: () => f.allies[2] };
    castMonsterSpell(foe, def({ spell: { name: 'ほのお', element: 'fire', min: 5, max: 5, target: 'all' } as MonsterDef['spell'] & object }), to, half, f.events);
    expect(at(f.events)).toEqual(['magic>ally0', 'magic>ally1', 'magic>ally2']);
    expect(f.events[0]!.fx).toMatchObject({ element: 'fire', by: { side: 'enemy', i: 1 } });
    f.events.length = 0;
    releaseMonsterCharge(foe, undefined, to, half, f.events);
    expect(f.events[0]!.fx).toMatchObject({ kind: 'damage', heavy: true, to: { side: 'ally', i: 2 } });
    f.events.length = 0;
    useMonsterDebuff(foe, { name: 'どく', status: 'poison', chance: 1, turns: 2, target: 'all' } as Parameters<typeof useMonsterDebuff>[1], f.allies, half, f.events);
    expect(f.events[0]!.fx).toMatchObject({ cast: true, status: 'poison' });
    expect(at(f.events)).toEqual(['status>ally0', 'status>ally1', 'status>ally2']);
    f.events.length = 0;
    useMonsterDebuff(foe, { name: 'どく', status: 'poison', chance: 0, turns: 2, target: 'all' } as Parameters<typeof useMonsterDebuff>[1], f.allies, half, f.events);
    expect(f.events.filter((e) => e.fx?.miss)).toHaveLength(3); // 前からの毒が残っていても、効かなければ miss
    f.events.length = 0;
    f.allies[1]!.statuses = [{ id: 'defUp', turns: 3 }];
    useMonsterCancel(foe, { name: 'いき', kind: 'buffs' }, f.allies, f.events);
    expect(at(f.events)).toEqual(['dispel>ally1']);
    f.events.length = 0;
    foe.fuse = true;
    runSelfDestruct(foe, def({ selfDestruct: { name: 'じばく', tell: '…' } }), f.allies, half, f.events);
    expect(f.events.filter((e) => e.fx?.heavy && e.fx.element === 'fire')).toHaveLength(3);
  });
  it('型の すいこみ は、吸われた味方と、回復した敵の両方', () => {
    const f = field();
    const d = def({ patternSets: [{ patterns: [{ weight: 1, steps: [{ move: 'drain', amount: 0.2, heal: 0.1, tell: '…' }, { move: 'attack' }] }] }] });
    patternAct(f.enemies[0]!, d, f.allies, half, f.events);
    expect(at(f.events)).toEqual(['drain>ally0', 'drain>ally1', 'drain>ally2', 'heal>enemy0']);
  });
  it('どうぐ: 使った行は名前だけなので付けず、効いた行に付く', () => {
    const f = field();
    useBattleItem({ player: f.allies[0]!, battleItems: { 'holy-water': 1 } } as unknown as BattleState, 'holy-water', f.sides, 0, half, f.events);
    expect(f.events[0]!.fx).toBeUndefined();
    expect(at(f.events)).toEqual(['heal>ally0', 'heal>ally1', 'heal>ally2']);
    expect(f.events[1]!.fx!.skill).toBeUndefined();
  });
  it('1 ターンを通しても fx が残る (構え・やくそう)。ふつうのこうげきには付かない', () => {
    const job: Archetype = 'guardian';
    const base = startBattle(job, 20, 5, 'ゆうしゃ', 1, 3, 2);
    const s: BattleState = { ...base, player: { ...base.player, mp: 99, hp: 20 }, allies: [{ ...base.player, mp: 99, hp: 20 }], enemies: [base.monster, { ...base.monster }], playerSkills: skillsForJob(job, 20) };
    const parry = s.playerSkills!.findIndex((k) => SKILLS[k.kind]?.parry);
    expect(parry).toBeGreaterThanOrEqual(0);
    expect(resolveTurnMulti(s, 'skill', 1, parry).lastEvents[0]!.fx).toMatchObject({ kind: 'stance', to: { side: 'ally', i: 0 } });
    expect(resolveTurnMulti(s, 'herb', 1).lastEvents.find((e) => e.text.includes('やくそう'))!.fx).toMatchObject({ kind: 'heal' });
    const hit = resolveTurnMulti(s, 'attack', 1).lastEvents.find((e) => e.text.startsWith('ゆうしゃのこうげき'))!;
    expect(hit.fx).toBeUndefined();
  });
});
