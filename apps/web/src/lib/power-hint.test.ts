import { afterEach, describe, expect, it } from 'vitest';
import { DIALOGUE_SCENE_IDS, setDialogue } from '@aozoraquest/core';
import { emptyPowerResultLines, leavingTownPowerHint } from './power-hint';
import { battleResultLines } from './world-battle-result';

/** D-EARLY-003: パワーが少ないときの ひとこと は会話データ (power.low・power.empty) の物語のことば。 */
describe('power-hint', () => {
  afterEach(() => setDialogue(null));
  const REQUIRED = DIALOGUE_SCENE_IDS.map((id) => ({ id, lines: [{ text: 'て。' }] }));
  const data = () => setDialogue({ scenes: [...REQUIRED,
    { id: 'power.low', lines: [{ text: '（胸の奥の ことばの ちからが、かすかになっている……）' }] },
    { id: 'power.empty', lines: [{ text: '（ことばの ちからが、もう残っていない）' }] },
  ] });

  it('町を出るとき: パワー 5 以下 (0 も) なら power.low、6 以上や不明なら出さない', () => {
    data();
    expect(leavingTownPowerHint(0)).toBe('（胸の奥の ことばの ちからが、かすかになっている……）');
    expect(leavingTownPowerHint(5)).not.toBeNull();
    expect(leavingTownPowerHint(6)).toBeNull();
    expect(leavingTownPowerHint(null)).toBeNull();
  });

  it('パワー 0 で勝った結果の行に power.empty を足す。データが無ければ足さない', () => {
    data();
    expect(battleResultLines({ unrewarded: true }, 'win', null)).toEqual(['あおぞらパワーが足りなかった…', 'けいけんちも素材も得られなかった。', '（ことばの ちからが、もう残っていない）']);
    setDialogue(null);
    expect(emptyPowerResultLines()).toEqual([]);
    expect(leavingTownPowerHint(0)).toBeNull();
  });
});
