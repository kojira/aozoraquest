import { describe, expect, it } from 'vitest';
import { dominantSkyPhase, skyPhaseAt, skyWeightsAt } from './sky-phase';

const at = (h: number, m = 0) => new Date(2026, 11, 9, h, m, 0);

describe('skyPhaseAt (端末の時刻 → 朝・昼・夕方・夜)', () => {
  it.each([
    [4, 59, 'night'],
    [5, 0, 'morning'],
    [8, 59, 'morning'],
    [9, 0, 'day'],
    [16, 29, 'day'],
    [16, 30, 'evening'],
    [18, 59, 'evening'],
    [19, 0, 'night'],
    [0, 0, 'night'],
    [23, 59, 'night'],
  ] as const)('%i:%i は %s', (h, m, phase) => {
    expect(skyPhaseAt(at(h, m))).toBe(phase);
  });
});

describe('skyWeightsAt (境目のまわりは混ぜる)', () => {
  const sum = (w: Record<string, number>) => Object.values(w).reduce((a, b) => a + b, 0);

  it('境目から離れていれば 1 つの空だけ', () => {
    expect(skyWeightsAt(at(12))).toEqual({ morning: 0, day: 1, evening: 0, night: 0 });
    expect(skyWeightsAt(at(2))).toEqual({ morning: 0, day: 0, evening: 0, night: 1 });
  });

  it('境目ちょうどは前後が半分ずつ', () => {
    const w = skyWeightsAt(at(9));
    expect(w.morning).toBeCloseTo(0.5);
    expect(w.day).toBeCloseTo(0.5);
  });

  it('夜 → 朝の境目 (5:00) の前後も混ざる', () => {
    const before = skyWeightsAt(at(4, 45));
    expect(before.night).toBeCloseTo(0.75);
    expect(before.morning).toBeCloseTo(0.25);
    expect(dominantSkyPhase(before)).toBe('night');
    expect(dominantSkyPhase(skyWeightsAt(at(5, 15)))).toBe('morning');
  });

  it('どの時刻でも重みの合計は 1', () => {
    for (let m = 0; m < 24 * 60; m += 7) expect(sum(skyWeightsAt(at(0, m)))).toBeCloseTo(1);
  });
});
