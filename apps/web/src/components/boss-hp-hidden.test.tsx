// @vitest-environment jsdom
/** D-BOSSHP-001: 体力を見抜ける職でも、ボス (ストーリー専用の敵) の残り HP は「？」。数字もバーも出さない。
 *  D-BOSSNAME-001: ボスは絵の下に名前も出さない。 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { setMonsterOverrides, startBattle, type BattleState } from '@aozoraquest/core';
import { TEST_MONSTERS } from '@aozoraquest/core/src/__tests__/helpers/monster-fixture';
import { WorldBattleControls } from './world-battle-controls';

const ROAD = 'sky-slime', BOSS = 'test-boss';
beforeEach(() => setMonsterOverrides([...TEST_MONSTERS, { ...TEST_MONSTERS[0]!, id: BOSS, storyOnly: true }]));
afterEach(() => { cleanup(); setMonsterOverrides(TEST_MONSTERS); });

const shown = (ids: string[], vitals = true) => {
  const base = startBattle('sage', 5, 5, 'ゆうしゃ', 1, 3, 2);
  const enemies = ids.map((monsterId, i) => ({ ...base.monster, monsterId, name: `てき${i}`, hp: 41, maxHp: 97 }));
  const s: BattleState = { ...base, monsterId: ids[0]!, monster: enemies[0]!, enemies };
  return render(<WorldBattleControls state={s} phase="input" busy={false} showEnemyVitals={vitals} resultLines={[]} onCommand={vi.fn()} onAdvance={vi.fn()} />).container;
};

describe('ボスの名前と HP', () => {
  it('1 体: 「？」だけ。ふつうの敵は名前・数字・バーが出る', () => {
    const boss = shown([BOSS]);
    expect(boss.textContent).not.toContain('てき0');
    expect(boss.textContent).toContain('HP ？');
    expect(boss.textContent).not.toMatch(/41|97/);
    expect(boss.querySelector('[data-hp-bar]')).toBeNull();
    cleanup();
    const road = shown([ROAD]);
    expect(road.textContent).toContain('てき0');
    expect(road.textContent).toContain('41 / 97');
    expect(road.querySelector('[data-hp-bar]')).not.toBeNull();
  });

  it('体力を見抜けない職でも、名前はふつうの敵だけ', () => {
    expect(shown([BOSS], false).textContent).not.toMatch(/てき0|HP ？/);
    cleanup();
    expect(shown([ROAD], false).textContent).toContain('てき0');
    cleanup();
    expect([...shown([BOSS, ROAD], false).querySelectorAll('[data-enemy-name]')].map((e) => e.textContent)).toEqual(['てき1']);
  });

  it('群れ: 敵ごとに見る', () => {
    const [boss, road] = [...shown([BOSS, ROAD]).querySelectorAll('[data-enemy-hp]')];
    expect(boss!.textContent).toBe('HP ？');
    expect(boss!.children).toHaveLength(1);
    expect(road!.textContent).toBe('41/97');
  });
});
