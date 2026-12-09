// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { EQUIPMENT, EQUIPMENT_BY_ID, ITEMS, setItemOverrides, setShopOverrides, tierForRegion, townShopStock, worldOverlay } from '@aozoraquest/core';
import { ShopModal } from './shop-modal';

describe('ShopModal の値段表示', () => {
  afterEach(() => { cleanup(); setItemOverrides(null); });

  it('素材 0 の品は「パワーN」だけを出し、「×0」を出さない (#795)', () => {
    const town = worldOverlay().towns[0]!;
    const stock = townShopStock(town, 0);
    const [freeId, paidId] = stock.equipment;
    const items = Object.entries(ITEMS).map(([id, v]) => ({ id, name: v.name, ...(v.key ? { key: true } : {}) }));
    setItemOverrides({ items, equipment: EQUIPMENT.map((e) => (e.id === freeId ? { ...e, price: { ...e.price, materials: 0 } } : e)) });
    const free = EQUIPMENT_BY_ID[freeId!]!;
    const paid = EQUIPMENT_BY_ID[paidId!]!;
    expect(paid.price.materials).toBeGreaterThan(0);
    const materialName = ITEMS[stock.materialId]?.name ?? stock.materialId;
    render(
      <ShopModal town={town} townIndex={0} archetype={null} balance={99} materials={{}} pieces={[]} equippedRkeys={[]}
        busy={false} lastAction={null} errorText={null} onCraft={vi.fn()} onForge={vi.fn()} onSell={vi.fn()} onBuy={vi.fn()} onClose={vi.fn()} />,
    );
    expect(screen.getAllByText(`パワー${free.price.power}`).length).toBeGreaterThan(0);
    expect(screen.queryByText(`パワー${free.price.power} + ${materialName} ×0`)).toBeNull();
    expect(screen.getByText(`パワー${paid.price.power} + ${materialName} ×${paid.price.materials}`)).toBeTruthy();
  });
});

describe('ShopModal の「おすすめ」(D-BALANCE-002)', () => {
  afterEach(() => cleanup());

  it('店名の下に、その街の帯のおすすめ (装備の段と Lv) を出す', () => {
    const t1 = worldOverlay().towns.find((t) => tierForRegion(t.region) === 1)!;
    const t2 = worldOverlay().towns.find((t) => tierForRegion(t.region) === 2)!;
    for (const [town, want] of [[t1, 'おすすめ：1段目の装備・Lv3'], [t2, 'おすすめ：2段目の装備・Lv11']] as const) {
      render(
        <ShopModal town={town} townIndex={0} archetype={null} balance={0} materials={{}} pieces={[]} equippedRkeys={[]}
          busy={false} lastAction={null} errorText={null} onCraft={vi.fn()} onForge={vi.fn()} onSell={vi.fn()} onBuy={vi.fn()} onClose={vi.fn()} />,
      );
      expect(screen.getByTestId('tier-recommend').textContent).toBe(want);
      cleanup();
    }
  });
});

describe('ShopModal の「おすすめ」は店が売る段から (D-DEVPLAY-BUGS-001)', () => {
  afterEach(() => { cleanup(); setShopOverrides(null); });

  it('壁の手前の店 (jobSet) は 2 段目を売るので、tier1 の街でも 2 段目の おすすめ を出す', () => {
    const town = worldOverlay().towns.find((t) => tierForRegion(t.region) === 1)!;
    setShopOverrides([{ x: town.x, y: town.y, equipment: ['wp-knife'], jobSet: true }]);
    render(
      <ShopModal town={town} townIndex={0} archetype="warrior" balance={0} materials={{}} pieces={[]} equippedRkeys={[]}
        busy={false} lastAction={null} errorText={null} onCraft={vi.fn()} onForge={vi.fn()} onSell={vi.fn()} onBuy={vi.fn()} onClose={vi.fn()} />,
    );
    expect(screen.getByTestId('tier-recommend').textContent).toBe('おすすめ：2段目の装備・Lv11');
  });
});

describe('ShopModal の「どうぐ」(D-ITEM-001)', () => {
  afterEach(() => { cleanup(); setItemOverrides(null); });
  const town = worldOverlay().towns[0]!;
  const withSale = () => setItemOverrides({
    items: [...Object.entries(ITEMS).map(([id, v]) => ({ id, ...v })),
      { id: 'nemuri-kona', name: 'ねむりごな', desc: '敵 1 体を眠らせる', price: { power: 3, materials: 1 }, shopTier: 1,
        battle: { effects: [{ kind: 'status', status: 'sleep', target: 'enemy', chance: 0.7, turns: 3 }] } }],
    equipment: [...EQUIPMENT],
  });
  const view = (balance: number, materials: Record<string, number>, onBuy = vi.fn()) => {
    render(
      <ShopModal town={town} townIndex={0} archetype={null} balance={balance} materials={materials} pieces={[]} equippedRkeys={[]}
        busy={false} lastAction={null} errorText={null} onCraft={vi.fn()} onForge={vi.fn()} onSell={vi.fn()} onBuy={onBuy} onClose={vi.fn()} />,
    );
    return onBuy;
  };

  it('値段・desc・持っている数を出し、「かう」で onBuy', () => {
    withSale();
    const stock = townShopStock(town, 0);
    const materialName = ITEMS[stock.materialId]?.name ?? stock.materialId;
    const onBuy = view(10, { [stock.materialId]: 1, 'nemuri-kona': 2 });
    expect(screen.getByText('ねむりごな')).toBeTruthy();
    expect(screen.getByText('敵 1 体を眠らせる')).toBeTruthy();
    expect(screen.getByText('所持2')).toBeTruthy();
    expect(screen.getByText(`パワー3 + ${materialName} ×1`)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'かう' }));
    expect(onBuy).toHaveBeenCalledWith('nemuri-kona');
  });

  it('パワーか素材が足りなければ「かう」は押せない', () => {
    withSale();
    const stock = townShopStock(town, 0);
    view(2, { [stock.materialId]: 1 });
    expect((screen.getByRole('button', { name: 'かう' }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    view(10, {});
    expect((screen.getByRole('button', { name: 'かう' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('値段の無い品しかなければ「どうぐ」の段は出ない', () => {
    view(10, {});
    expect(screen.queryByRole('button', { name: 'かう' })).toBeNull();
  });
});

describe('ShopModal の きたえる (D-PARTY-004 §6・#917)', () => {
  afterEach(() => { cleanup(); setItemOverrides(null); });
  const town = worldOverlay().towns[0]!;
  const id = townShopStock(town, 0).equipment[0]!;
  const pieces = ['a', 'b', 'c'].map((rkey) => ({ rkey, itemId: id, level: 0, at: '2026-01-01T00:00:00Z' }));
  const view = (allyWorn: ReadonlyMap<string, number> = new Map()) => render(
    <ShopModal town={town} townIndex={0} archetype={null} balance={0} materials={{}} pieces={pieces} equippedRkeys={['a']} allyWorn={allyWorn}
      busy={false} lastAction={null} errorText={null} onCraft={vi.fn()} onForge={vi.fn()} onSell={vi.fn()} onBuy={vi.fn()} onClose={vi.fn()} />,
  );

  it('3 本のうち 主人公と仲間が 1 本ずつ着ていたら、のこり 2 本の組を出さない', () => {
    view(new Map([[`${id}+0`, 1]]));
    expect(screen.queryByRole('button', { name: /きたえる/ })).toBeNull();
  });

  it('仲間が着ていなければ、主人公の着ていない 2 本で きたえられる', () => {
    view();
    expect(screen.getByRole('button', { name: /きたえる/ })).toBeTruthy();
  });
});
