// @vitest-environment jsdom
/** D-FINALE-FB-001: 大きい敵は画面の真ん中の層に 1 つだけ出す。とくぎを封じられた人には しるしが出て、とくぎを選べない。 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { setMonsterOverrides, startBattle, type BattleState, type StatusInstance } from '@aozoraquest/core';
import { TEST_MONSTERS } from '@aozoraquest/core/src/__tests__/helpers/monster-fixture';
import { WorldBattleControls } from './world-battle-controls';

const SMALL = 'sky-slime', BIG = 'test-big';
beforeEach(() => setMonsterOverrides([...TEST_MONSTERS, { ...TEST_MONSTERS[0]!, id: BIG, artScale: 2 }]));
afterEach(() => { cleanup(); setMonsterOverrides(TEST_MONSTERS); });

const shown = (monsterId: string, statuses: StatusInstance[] = []) => {
  const base = startBattle('mage', 20, 5, 'ゆうしゃ', 1, 20, 2);
  const s: BattleState = { ...base, monsterId, monster: { ...base.monster, name: 'てき' }, player: { ...base.player, mp: base.player.maxMp, statuses } };
  return render(<WorldBattleControls state={s} phase="input" busy={false} showEnemyVitals={false} resultLines={[]} onCommand={vi.fn()} onAdvance={vi.fn()} />).container;
};

describe('大きい敵の場所', () => {
  it('大きい敵の絵は真ん中の層にだけ出て、名前も出る。ふつうの敵は今までの場所', () => {
    const big = shown(BIG);
    expect(big.querySelectorAll('[data-foe-art]')).toHaveLength(1);
    expect(big.querySelector('[data-foe-center] [data-foe-art]')).not.toBeNull();
    expect(big.textContent).toContain('てき');
    cleanup();
    const small = shown(SMALL);
    expect(small.querySelector('[data-foe-center]')).toBeNull();
    expect(small.querySelectorAll('[data-foe-art]')).toHaveLength(1);
  });
});

describe('とくぎ封じ', () => {
  const enabledSkills = (c: HTMLElement, names: string[]) => [...c.querySelectorAll('button')].filter((b) => names.includes(b.textContent?.trim() ?? '') && !b.disabled).length;
  it('封じられると しるしが出て、MP があっても とくぎを 1 つも押せない', () => {
    const names = startBattle('mage', 20, 5, 'ゆうしゃ', 1, 20, 2).playerSkills.map((k) => k.name);
    const free = shown(SMALL);
    expect(free.querySelector('[data-sealed]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'とくぎ' }));
    expect(enabledSkills(free, names)).toBeGreaterThan(0);
    cleanup();
    const sealed = shown(SMALL, [{ id: 'skillSeal', turns: 2 }]);
    expect(sealed.querySelector('[data-sealed]')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'とくぎ' }));
    expect(document.querySelectorAll('[data-battle-window] button')).toHaveLength(names.length);
    expect(enabledSkills(sealed, names)).toBe(0);
  });
});
