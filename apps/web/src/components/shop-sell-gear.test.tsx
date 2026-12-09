// @vitest-environment jsdom
/** D-GEAR-SELL-001: なんでも屋の「うる」タブ (店のひきとり)。中古に出すタブは「出品」。 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { EQUIPMENT_BY_ID, gearSellPrice, maxShopGradeForTier, tierForRegion, worldOverlay } from '@aozoraquest/core';
import { ShopModal } from './shop-modal';
import type { MarketView } from '@/lib/use-market';

vi.mock('@/lib/handle-cache', () => ({ useHandle: () => ({ handle: null, state: 'transient' }) }));

const town = worldOverlay().towns.find((t) => maxShopGradeForTier(tierForRegion(t.region)) === 1)!;
const CLUB = EQUIPMENT_BY_ID['wp-club']!;
const SWORD = EQUIPMENT_BY_ID['wp-travel-sword']!;
const market: MarketView = { me: 'did:plc:me', shelf: [], listings: [], busy: false, error: null, sold: [], bought: null, buy: vi.fn(), list: vi.fn(), cancel: vi.fn() };
const pieces = [
  { rkey: 'c1', itemId: CLUB.id, level: 3, at: '' },
  { rkey: 'c2', itemId: CLUB.id, level: 0, at: '' },
  { rkey: 's1', itemId: SWORD.id, level: 5, at: '' },
  { rkey: 'x1', itemId: 'wp-star-sword', level: 0, at: '' },
];
const view = (onSellGear = vi.fn(), equippedRkeys: string[] = ['c2']) => {
  render(
    <ShopModal town={town} townIndex={0} archetype="warrior" balance={10} materials={{}} pieces={pieces} equippedRkeys={equippedRkeys}
      busy={false} lastAction={null} errorText={null} onCraft={vi.fn()} onForge={vi.fn()} onSell={vi.fn()} onBuy={vi.fn()} onSellGear={onSellGear} onClose={vi.fn()} market={market} />,
  );
  return onSellGear;
};

describe('なんでも屋の「うる」(D-GEAR-SELL-001)', () => {
  afterEach(cleanup);

  it('タブは みせ / うる / 中古 / 出品', () => {
    view();
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['みせ', 'うる', '中古', '出品']);
  });

  it('品ごとに ひきとりの値段。そうび中・カジノの景品は選べず、理由を出す', () => {
    view();
    fireEvent.click(screen.getByRole('tab', { name: 'うる' }));
    expect(screen.getByLabelText(`こんぼう+3 パワー+${gearSellPrice(CLUB, 3)}`)).toBeTruthy();
    expect(screen.getByLabelText(`たびのつるぎ+5 パワー+${gearSellPrice(SWORD, 5)}`)).toBeTruthy();
    expect(screen.getByText('そうび中 (はずしてから うれる)')).toBeTruthy();
    expect(screen.getByText('カジノの けいひんは うれない')).toBeTruthy();
    expect(screen.getAllByRole('checkbox')).toHaveLength(2);
  });

  it('いくつか選ぶと合計が出て、たしかめてから まとめて うる', () => {
    const onSellGear = view();
    fireEvent.click(screen.getByRole('tab', { name: 'うる' }));
    const btn = () => screen.getByRole('button', { name: /こ うる/ }) as HTMLButtonElement;
    expect(btn().disabled).toBe(true);
    for (const cb of screen.getAllByRole('checkbox')) fireEvent.click(cb);
    const sum = gearSellPrice(CLUB, 3) + gearSellPrice(SWORD, 5);
    expect(btn().textContent).toBe(`2こ うる → パワー +${sum}`);
    fireEvent.click(btn());
    expect(onSellGear).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'うる!' }));
    expect(onSellGear).toHaveBeenCalledWith(['c1', 's1']);
  });
});
