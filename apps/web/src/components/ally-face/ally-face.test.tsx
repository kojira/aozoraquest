/**
 * 写真の無い人の顔の絵 (D-ALLYFACE-001)。
 * ギルドの冒険者の名前は全員が表にあり、絵がかぶらない。同じ名前はいつも同じ顔。
 */
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ARCHETYPES, NOVICE_ID, RECRUIT_NAMES, type HeroClass } from '@aozoraquest/core';
import { AllyFace } from './ally-face';
import { faceLookOf, NAME_ROWS } from './looks';

const markup = (name: string | undefined, archetype: HeroClass, size: number) => renderToStaticMarkup(<AllyFace name={name} archetype={archetype} size={size} />);
const JOBS: readonly HeroClass[] = [NOVICE_ID, ...ARCHETYPES];

describe('名前ごとの顔', () => {
  it('ギルドの冒険者の名前は全員が表にある (余分も無い)', () => {
    expect(Object.keys(NAME_ROWS).sort()).toEqual([...RECRUIT_NAMES].sort());
  });

  it('大きい絵も 12px の絵も、80 人で同じものが無い', () => {
    for (const size of [44, 12]) expect(new Set(RECRUIT_NAMES.map((n) => markup(n, 'warrior', size))).size).toBe(RECRUIT_NAMES.length);
  });

  it('表に無い名前も、いつも同じ見た目になり、名前どうしで違う', () => {
    const before = markup('カイト', 'warrior', 44);
    faceLookOf('ミオ');
    expect(markup('カイト', 'warrior', 44)).toBe(before);
    expect(markup('ミオ', 'warrior', 44)).not.toBe(before);
    expect(markup('constructor', 'warrior', 44)).not.toContain('undefined');
  });

  it('全部の名前 × ジョブで、壊れた値と id が無い。ジョブごとに絵が違う', () => {
    for (const size of [44, 12]) for (const n of [undefined, ...RECRUIT_NAMES]) {
      const all = JOBS.map((j) => markup(n, j, size));
      expect(new Set(all).size).toBe(JOBS.length);
      for (const m of all) expect(m).not.toMatch(/undefined|NaN|\sid=/);
    }
  });

  it('20px までは細部を省いた絵 (HUD で重くしない)', () => {
    for (const j of JOBS) expect((markup('ミオリ', j, 12).match(/<(path|circle|ellipse|rect)/g) ?? []).length).toBeLessThanOrEqual(6);
  });
});
