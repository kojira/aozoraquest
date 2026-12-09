/**
 * 装備を なんでも屋に うる (店のひきとり。D-GEAR-SELL-001)。値段のきまりはここ 1 か所。
 * edge (ひきとりの権威) と web (「うる」の画面) が同じ関数を使う。
 *
 * - **値打ち** (`gearAcquisitionValue`) = その品を いちばん安く手に入れる道の、パワーに直した値。
 *   店で作る (パワー + 魔石 ÷ 15) と、魔石の交換 (魔石 ÷ 15・どうぐで払う品は 0) のうち安いほう。
 *   魔石 ÷ 15 は 魔石のひきとりのレート (SALE_TUNING)。どうぐは ひきとれないので 0 と数える。
 * - **ひきとり** (`gearSellPrice`) = 切り捨て(値打ち × 0.3 × (1 + 0.1 × 強化値))。マイナスの強化値は 0 と数える。
 *   +10 でも値打ちの 6 割 = 「作る → うる」「交換 → うる」でパワーは増えない。
 * - 店に並ばない品 (貴重な装備・カジノの景品。shopForbiddenDef) は うれない。値打ちが 0 になる品は ひきとれない。
 * 装備中かどうかは持ち主の state が要るので edge (overWorn) で見る。
 */
import { SALE_TUNING, type EquipmentDef } from './equipment.js';
import { shopForbiddenDef } from './revive.js';
import { shopOverrides, type ShopOverride } from './shop-data.js';

export const GEAR_SELL_TUNING = {
  /** 値打ちのうち返す割合。 */
  refundRate: 0.3,
  /** 強化値 1 あたりに足す割合 (+10 で 2 倍)。 */
  perLevel: 0.1,
} as const;

/** その品を いちばん安く手に入れる道の、パワーに直した値。店に並ばない品は 0。shops は いま読み込んでいる店のデータ。 */
export function gearAcquisitionValue(def: EquipmentDef, shops: readonly Pick<ShopOverride, 'exchange'>[] = shopOverrides()): number {
  if (shopForbiddenDef(def)) return 0;
  let value = def.price.power + def.price.materials / SALE_TUNING.materialsPerPower;
  for (const shop of shops) {
    for (const entry of shop.exchange ?? []) {
      if (entry.equipmentId !== def.id) continue;
      value = Math.min(value, entry.stones !== undefined ? entry.stones / SALE_TUNING.materialsPerPower : 0);
    }
  }
  return value;
}

/** ひきとりの値段 (パワー)。0 なら ひきとれない。 */
export function gearSellPrice(def: EquipmentDef, level: number, shops?: readonly Pick<ShopOverride, 'exchange'>[]): number {
  const mult = GEAR_SELL_TUNING.refundRate * (1 + GEAR_SELL_TUNING.perLevel * Math.max(0, level));
  return Math.floor(gearAcquisitionValue(def, shops) * mult);
}

/** うれない理由。 */
export type GearUnsellableReason = 'casino' | 'precious' | 'no_value';

/** その品が うれるか。うれれば値段、うれなければ理由 (画面で薄い字で出す)。 */
export function gearSellable(def: EquipmentDef, level: number): { ok: true; price: number } | { ok: false; reason: GearUnsellableReason } {
  if (def.casinoOnly) return { ok: false, reason: 'casino' };
  if (shopForbiddenDef(def)) return { ok: false, reason: 'precious' };
  const price = gearSellPrice(def, level);
  return price > 0 ? { ok: true, price } : { ok: false, reason: 'no_value' };
}
