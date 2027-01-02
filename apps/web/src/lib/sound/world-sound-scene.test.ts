/** D-SOUND-001 §3: 場面ごとの曲とジングル。 */
import { describe, expect, it } from 'vitest';
import { MONSTERS, setMonsterOverrides } from '@aozoraquest/core';
import { worldSound as worldSoundOf, type WorldSoundBattle } from './world-sound-scene';

const worldSound = (loaded: boolean, battle: WorldSoundBattle | null, indoors: boolean) => worldSoundOf({ loaded, battle, indoors, tier: 1, opening: false, casino: false });
import { battleLineSe } from './battle-line-se';

const b = (over: Partial<WorldSoundBattle> & { outcome?: string; monsterId?: string; story?: { canFlee: boolean } }): WorldSoundBattle => ({
  battleId: 'b1', phase: over.phase ?? 'message',
  state: { monsterId: over.monsterId ?? 'none', outcome: (over.outcome ?? 'ongoing') as never, ...(over.story ? { story: over.story } : {}) },
  ...(over.awarded ? { awarded: over.awarded } : {}),
});

describe('場面の曲 (D-SOUND-001)', () => {
  it('外は field、街と建物の中は town、読み込み前は曲なし', () => {
    expect(worldSound(true, null, false)).toEqual({ scene: 'field', jingle: null });
    expect(worldSound(true, null, true)).toEqual({ scene: 'town', jingle: null });
    expect(worldSound(false, null, false).scene).toBeNull();
  });
  it('ふつうの戦闘は battle、ストーリーの敵は boss', () => {
    expect(worldSound(true, b({}), true).scene).toBe('battle');
    expect(worldSound(true, b({ story: { canFlee: false } }), false).scene).toBe('boss');
    const base = [...MONSTERS];
    setMonsterOverrides([...base, { ...base[0]!, id: 'test-boss', storyOnly: true }]);
    expect(worldSound(true, b({ monsterId: 'test-boss' }), false).scene).toBe('boss');
    expect(worldSound(true, b({ monsterId: base[0]!.id }), false).scene).toBe('battle');
    setMonsterOverrides(base);
  });
  it('変身の場面: 前の曲 → 曲なし → omen → 変身後の曲。変身のあとは final2 のまま', () => {
    const at = (stage?: 'quiet' | 'rise' | 'change' | 'done', phase: 'message' | 'input' = 'message') => worldSound(true, { battleId: 'b1', phase, stage, state: { monsterId: 'mask-2', outcome: 'ongoing', lastEvents: [{ actor: 'monster', text: 'x', transform: 'quiet' }] } }, false).scene;
    expect([at(), at('quiet'), at('rise'), at('change'), at('done'), at(undefined, 'input')]).toEqual(['final', null, 'omen', 'omen', 'final2', 'final2']);
    expect(worldSound(true, b({ monsterId: 'mask-1' }), false).scene).toBe('final');
  });
  it('勝ったら victory (レベルが上がったら levelup も)、負けたら曲を止めて defeat', () => {
    expect(worldSound(true, b({ phase: 'result', outcome: 'win' }), false)).toEqual({ scene: 'victory', jingle: null });
    expect(worldSound(true, b({ phase: 'result', outcome: 'win', awarded: { leveledUp: { to: 2 } } }), false).jingle).toEqual({ id: 'levelup', key: 'b1:levelup' });
    expect(worldSound(true, { ...b({ phase: 'message', outcome: 'lose' }), defeat: 'dark' }, false)).toMatchObject({ scene: null, jingle: null }); // 暗くなるあいだは曲が消えるだけ
    expect(worldSound(true, b({ phase: 'result', outcome: 'lose' }), false)).toEqual({ scene: null, jingle: { id: 'defeat', key: 'b1:defeat' } });
  });
});

describe('戦闘の行の効果音 (D-SOUND-001 §4)', () => {
  it('味方の攻撃は hit、敵からは damage、会心・じゅもん・回復・たおした', () => {
    expect(battleLineSe('スライムに5のダメージ', 'player')).toBe('hit');
    expect(battleLineSe('たびびとに8のダメージ', 'monster')).toBe('damage');
    expect(battleLineSe('会心の一撃!! スライムに20のダメージ')).toBe('critical');
    expect(battleLineSe('たびびとの魔法!')).toBe('spell');
    expect(battleLineSe('スライムに5のダメージ。スライムをたおした!')).toBe('defeat');
    expect(battleLineSe('HPが12回復。')).toBe('heal');
  });
});

describe('地方・タイトル・イービル・マスク・カジノ (D-SOUND-001 PR3)', () => {
  const at = (over: Partial<Parameters<typeof worldSoundOf>[0]>) => worldSoundOf({ loaded: true, battle: null, indoors: false, tier: 1, opening: false, casino: false, ...over }).scene;
  it('外の曲は地方の危険度で 3 つ: tier 1–2 field / 3–5 field2 / 6–8 field3', () => {
    expect([1, 2, 3, 5, 6, 8].map((tier) => at({ tier }))).toEqual(['field', 'field', 'field2', 'field2', 'field3', 'field3']);
    expect(at({ tier: 7, indoors: true })).toBe('town');
  });
  it('はじめての開始の会話は title、カジノを開いている間は casino', () => {
    expect(at({ opening: true, indoors: true })).toBe('title');
    expect(at({ casino: true, indoors: true })).toBe('casino');
  });
  it('イービル・マスクは final、2 つめの姿は final2。勝てば victory', () => {
    expect(at({ battle: b({ monsterId: 'mask-1', story: { canFlee: false } }) })).toBe('final');
    expect(at({ battle: b({ monsterId: 'mask-2', story: { canFlee: false } }) })).toBe('final2');
    expect(at({ battle: b({ monsterId: 'mask-2', phase: 'result', outcome: 'win' }) })).toBe('victory');
  });
});
