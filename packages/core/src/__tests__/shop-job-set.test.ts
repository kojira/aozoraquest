/**
 * D-EARLY-003: 店の上書きに jobSet: true があれば、tier1 の店でも 買う人の職の 1 つ上の段の 1 式 (jobGradeSet) を足す。
 * 2 段目の装備が tier2 の壁 (地方 50・42) の向こうの店でしか買えず、1 段目のまま壁を越えることになっていた。
 * 足す段は その店の tier + 1 (壁の手前の 1 軒だけで使う)。印の無い tier1 の店は今までどおり 1 段目だけ。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { EQUIPMENT_BY_ID, jobGradeSet, setShopOverrides, tierForRegion, townRecommendLabel, townShopGrade, townShopStock, worldOverlay } from '../index.js';

const t1 = () => worldOverlay().towns.find((t) => tierForRegion(t.region) === 1)!;

describe('店の上書きの jobSet (D-EARLY-003)', () => {
  afterEach(() => setShopOverrides(null));

  it('jobSet の tier1 の店は 買う人の職の 2 段目の 1 式を足す。買う人がいなければ足さない', () => {
    const town = t1();
    setShopOverrides([{ x: town.x, y: town.y, equipment: ['wp-knife'], jobSet: true }]);
    const stock = townShopStock(town, 0, 'warrior');
    expect(stock.equipment).toEqual(['wp-knife', ...jobGradeSet('warrior', 2)]);
    expect(stock.equipment.some((id) => EQUIPMENT_BY_ID[id]?.grade === 2)).toBe(true);
    expect(townShopStock(town, 0).equipment).toEqual(['wp-knife']);
  });

  it('印の無い tier1 の店は 1 段目だけ (今までどおり)', () => {
    const town = t1();
    setShopOverrides([{ x: town.x, y: town.y, equipment: ['wp-knife'] }]);
    expect(townShopStock(town, 0, 'warrior').equipment).toEqual(['wp-knife']);
  });

  it('見出しの おすすめ は店が売る段から: jobSet の tier1 の店は 2 段目の帯、印の無い店は 1 段目 (D-DEVPLAY-BUGS-001)', () => {
    const town = t1();
    setShopOverrides([{ x: town.x, y: town.y, equipment: ['wp-knife'], jobSet: true }]);
    expect(townShopGrade(town)).toBe(2);
    expect(townRecommendLabel(town)).toBe('おすすめ：2段目の装備・Lv11');
    setShopOverrides([{ x: town.x, y: town.y, equipment: ['wp-knife'] }]);
    expect(townShopGrade(town)).toBe(1);
    expect(townRecommendLabel(town)).toBe('おすすめ：1段目の装備・Lv3');
  });

  it('jobSet が真偽値でなければ読み込みで弾く', () => {
    const town = t1();
    expect(() => setShopOverrides([{ x: town.x, y: town.y, jobSet: 'yes' as unknown as boolean }])).toThrow(/jobSet/);
  });
});
