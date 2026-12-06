/**
 * 段をこえる壁は装備 (D-GEARWALL-001)。
 * D-BALANCE-005 のあと、地方3 を 1 つ前の段 (grade2) の装備で歩くと 4 人で 1 戦 80% (目安は 70% 前後) で、壁が無かった。
 * grade2 → grade3 の差が 武器 19 → 24・守り 35 → 45 (約 1.3 倍) と、ほかの段 (1.5〜1.8 倍) より小さいため。
 * grade2 の品の主な値 (こうげき・まもり・かしこさ・さいだいHP) を 武器 0.8 倍・ほかの部位 0.6 倍にして、grade2 → grade3 を 武器 1.6 倍・守り 2.1 倍にした
 * (地方3 の 1 つ前の装備 80 → 72%。地方2 をその段の装備で 99 → 98%、1 人 Lv11 で 85 → 76%)。
 */
import { describe, expect, it } from 'vitest';
import { GEAR_GRADES, GEAR_LADDER, type GearGrade } from '../index.js';

describe('装備の梯子: どの段も 1 つ上がると はっきり強くなる (D-GEARWALL-001)', () => {
  it('grade2 は 武器 15・守り 21 (前の 19・35 の 0.8 倍・0.6 倍)', () => {
    expect([GEAR_LADDER[2].weaponAtk, GEAR_LADDER[2].armorTotal]).toEqual([15, 21]);
  });

  it('grade2 から上は、1 段で武器も守りも 1.5 倍以上', () => {
    for (const g of GEAR_GRADES.filter((x) => x >= 3)) {
      const step = GEAR_LADDER[g], below = GEAR_LADDER[(g - 1) as GearGrade];
      expect(step.weaponAtk / below.weaponAtk, `g${g - 1}→g${g} 武器`).toBeGreaterThanOrEqual(1.5);
      expect(step.armorTotal / below.armorTotal, `g${g - 1}→g${g} 守り`).toBeGreaterThanOrEqual(1.5);
    }
  });

  it('grade1 → grade2 は下がりすぎない (武器も守りも 2 倍以上のまま。地方2 は前の段の装備で弱い)', () => {
    expect(GEAR_LADDER[2].weaponAtk / GEAR_LADDER[1].weaponAtk).toBeGreaterThanOrEqual(2);
    expect(GEAR_LADDER[2].armorTotal / GEAR_LADDER[1].armorTotal).toBeGreaterThanOrEqual(2);
  });
});
