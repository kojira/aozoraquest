import { describe, expect, it } from 'vitest';
import { SKILLS, fxSpecOf, type TurnEvent, type TurnFx } from '@aozoraquest/core';
import { battleMessageLines } from '@/lib/battle-message-lines';
import { battleLineFx } from './line-fx';
import { SKILL_LOOKS, fxLookOf } from './looks';

const me = { side: 'ally', i: 0 } as const;
const fire = (i: number, over: Partial<TurnFx> = {}): TurnFx => ({ kind: 'magic', skill: 'mage-flame', element: 'fire', to: { side: 'enemy', i }, by: me, ...over });
const ev = (text: string, over: Partial<TurnEvent> = {}): TurnEvent => ({ actor: 'player', text, ...over });
const stages = (events: TurnEvent[]) => battleLineFx(events).map((f) => (f ? `${f.stage}>${f.to.side}${f.to.i}` : '-'));

describe('行ごとのエフェクト (D-SKILLFX-001)', () => {
  it('技を出す行と当たる行に分かれ、行の数はメッセージと同じ', () => {
    const events = [ev('ゆうしゃのこうげき! スライムに3のダメージ', { damage: 3 }), ev('ゆうしゃの火炎! スライムに9のダメージ', { damage: 9, fx: fire(1) })];
    expect(stages(events)).toEqual(['-', '-', 'cast>enemy1', 'hit>enemy1']);
    expect(battleLineFx(events)).toHaveLength(battleMessageLines(events.map((e) => e.text)).length);
  });
  it('全体の技は、出すのは 1 回だけ、当たるのは 1 体ごと。間に弱点の行があっても切れない', () => {
    expect(stages([
      ev('ゆうしゃの火炎! Aに9のダメージ', { damage: 9, fx: fire(0) }), ev('弱点を突いた!'),
      ev('ゆうしゃはとげに2のダメージを受けた!', { damage: 2 }),
      ev('ゆうしゃの火炎! Bに9のダメージ', { damage: 9, fx: fire(1) }),
    ])).toEqual(['cast>enemy0', 'hit>enemy0', '-', '-', '-', 'hit>enemy1']);
  });
  it('別の人が同じ技を使えば、もう一度出す', () => {
    expect(stages([ev('Aの火炎! 9のダメージ', { damage: 9, fx: fire(0) }), ev('Bの火炎! 9のダメージ', { damage: 9, fx: fire(0, { by: { side: 'ally', i: 1 } }) })]))
      .toEqual(['cast>enemy0', 'hit>enemy0', 'cast>enemy0', 'hit>enemy0']);
  });
  it('外れた・効かなかった行では当たらない', () => {
    expect(stages([ev('ゆうしゃの突き! しかし かわされた', { damage: 0, fx: fire(0, { miss: true }) }), ev('きかなかった!', { fx: fire(0, { miss: true }) })])).toEqual(['cast>enemy0', '-', '-']);
  });
  it('会心は 1 段はでになる', () => {
    const [cast, hit] = battleLineFx([ev('ゆうしゃの火炎! 会心の一撃!! 9のダメージ', { damage: 9, fx: fire(0) })]);
    expect(hit!.look.tier).toBe(fxLookOf(fire(0)).tier + 1);
    expect(cast!.look.tier).toBe(fxLookOf(fire(0)).tier); // 出す行で先に分からない
  });
});

describe('技の見た目', () => {
  it('見た目を指定した技は、全部ほんとうにあるとくぎ', () => {
    expect(Object.keys(SKILL_LOOKS).filter((id) => !SKILLS[id])).toEqual([]);
  });
  it('どのとくぎの、どの効果にも見た目がある', () => {
    for (const def of Object.values(SKILLS)) for (const e of def.effects) {
      const look = fxLookOf({ ...fxSpecOf(e, def.id), to: me });
      expect(look?.color, `${def.id} ${e.kind}`).toMatch(/^\d+,\d+,\d+$/);
    }
  });
  it('攻撃の技に乗った状態は、その状態の見た目になる', () => {
    expect(fxLookOf({ kind: 'status', status: 'poison', skill: 'ninja-poison-hand', to: me }).shape).toBe('poison');
  });
  it('敵の大技は、ふつうの技よりはで', () => {
    expect(fxLookOf({ kind: 'damage', heavy: true, to: me }).tier).toBe(3);
  });
});
