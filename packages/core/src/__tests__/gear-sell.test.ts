/** D-GEAR-SELL-001: 装備を なんでも屋に うる。値段のきまり (gear-sell.ts) と「作る → うる」で増えないこと。 */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CRAFT_TUNING, EQUIPMENT, EQUIPMENT_BY_ID, SALE_TUNING, gearAcquisitionValue, gearSellPrice, gearSellable, setShopOverrides, worldOverlay,
  type EquipmentDef, type ShopExchangeEntry,
} from '../index.js';

/** dev の world.items / world.shops から、値段に効くところだけ抜いたもの (fixtures/gear-sell-dev.json)。 */
const DEV = JSON.parse(readFileSync(new URL('./fixtures/gear-sell-dev.json', import.meta.url), 'utf8')) as {
  equipment: Array<Pick<EquipmentDef, 'id' | 'price' | 'casinoOnly' | 'precious'>>;
  exchange: ShopExchangeEntry[];
};
const DEV_SHOPS = [{ exchange: DEV.exchange }];
const asDef = (e: (typeof DEV.equipment)[number]): EquipmentDef => ({ name: e.id, slot: 'charm', kind: 'charm', bonus: {}, grade: 1, ...e });
const LEVELS = Array.from({ length: CRAFT_TUNING.levelMax - CRAFT_TUNING.craftMin + 1 }, (_, i) => CRAFT_TUNING.craftMin + i);

afterEach(() => setShopOverrides(null));

describe('gearSellPrice (ひきとりの値段)', () => {
  it('値打ち × 0.3 × (1 + 0.1 × 強化値) を切り捨て。マイナスの強化値は ±0 と同じ', () => {
    const club = EQUIPMENT_BY_ID['wp-club']!; // power 8・魔石 2 → 値打ち 8 + 2/15
    expect(gearAcquisitionValue(club)).toBeCloseTo(8 + 2 / SALE_TUNING.materialsPerPower);
    expect([-1, 0, 1, 3, 5, 10].map((lv) => gearSellPrice(club, lv))).toEqual([2, 2, 2, 3, 3, 4]);
    const sword = EQUIPMENT_BY_ID['wp-travel-sword']!; // power 14・魔石 3
    expect([0, 5, 10].map((lv) => gearSellPrice(sword, lv))).toEqual([4, 6, 8]);
  });

  it('貴重な装備・カジノの景品は うれない (店に並ばない品と同じきまり)', () => {
    const prize = EQUIPMENT.find((e) => e.casinoOnly)!;
    expect(gearSellable(prize, 0)).toEqual({ ok: false, reason: 'casino' });
    const precious: EquipmentDef = { ...EQUIPMENT_BY_ID['wp-club']!, id: 'pc-x', precious: true, price: { power: 0, materials: 0 } };
    expect(gearSellable(precious, 3)).toEqual({ ok: false, reason: 'precious' });
    // 値札にパワーがついていても、貴重なら うれない
    expect(gearSellable({ ...precious, price: { power: 50, materials: 0 } }, 3)).toEqual({ ok: false, reason: 'precious' });
    expect(gearSellable(EQUIPMENT_BY_ID['wp-club']!, 0)).toEqual({ ok: true, price: 2 });
  });

  it('魔石の交換で安く手に入る品は、交換の値で決まる (魔石 3 個の おまもりは ひきとれない)', () => {
    const charm = EQUIPMENT_BY_ID['ch-traveler']!; // power 6
    const town = worldOverlay().towns[0]!;
    expect(gearSellPrice(charm, 0)).toBe(1);
    setShopOverrides([{ x: town.x, y: town.y, exchange: [{ equipmentId: charm.id, stones: 3 }] }]);
    expect(gearAcquisitionValue(charm)).toBeCloseTo(3 / SALE_TUNING.materialsPerPower);
    expect(gearSellable(charm, 10)).toEqual({ ok: false, reason: 'no_value' });
    // どうぐで払う交換は 0 と数える (どうぐは ひきとれない)
    setShopOverrides([{ x: town.x, y: town.y, exchange: [{ equipmentId: charm.id, cost: { herb: 4 } }] }]);
    expect(gearAcquisitionValue(charm)).toBe(0);
  });
});

describe('「作る → うる」でパワーは増えない (全部の品・全部の強化値)', () => {
  const check = (defs: readonly EquipmentDef[], shops?: Parameters<typeof gearSellPrice>[2]) => {
    let sellable = 0;
    for (const def of defs) {
      const value = gearAcquisitionValue(def, shops);
      // 店で作る値 (パワー + 魔石 ÷ 15) より値打ちが高くなることはない
      expect(value).toBeLessThanOrEqual(def.price.power + def.price.materials / SALE_TUNING.materialsPerPower);
      for (const lv of LEVELS) {
        const refund = gearSellPrice(def, lv, shops);
        expect(refund, `${def.id}+${lv}`).toBeGreaterThanOrEqual(0);
        if (refund > 0) expect(refund, `${def.id}+${lv}`).toBeLessThan(value);
      }
      if (gearSellPrice(def, 0, shops) > 0) sellable++;
    }
    return sellable;
  };

  it('dev のデータ: ひきとり < 手に入れる値打ち。交換で手に入る品は ひきとれない', () => {
    const defs = DEV.equipment.map(asDef);
    expect(defs.length).toBeGreaterThan(300);
    expect(check(defs, DEV_SHOPS)).toBeGreaterThan(250);
    for (const e of DEV.exchange) expect(gearSellPrice(asDef(DEV.equipment.find((d) => d.id === e.equipmentId)!), CRAFT_TUNING.levelMax, DEV_SHOPS)).toBe(0);
    for (const d of defs.filter((x) => x.casinoOnly || x.precious)) expect(gearSellPrice(d, CRAFT_TUNING.levelMax, DEV_SHOPS)).toBe(0);
  });

  it('同梱のデータ: 同じ', () => {
    expect(check(EQUIPMENT)).toBeGreaterThan(0);
  });
});
