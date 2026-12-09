import { describe, expect, it } from 'vitest';
import { EQUIPMENT, canEquip, heroClassOf, heroJobXpOf, jobDisplayName, mpGainsFor, playerCombatant, resolveTurn, skillsForJob, startBattle, NOVICE_ID, NOVICE_NAME, JOBS } from './index.js';

describe('見習い (D-DIAG-GATE-001)', () => {
  it('診断が無い・職が不正・素ステが無いと見習い、正しい診断はその職', () => {
    expect(heroClassOf(null)).toBe(NOVICE_ID);
    expect(heroClassOf({ archetype: 'not-a-job', rpgStats: {} })).toBe(NOVICE_ID);
    expect(heroClassOf({ archetype: 'warrior' })).toBe(NOVICE_ID);
    expect(heroClassOf({ archetype: 'warrior', rpgStats: { atk: 20 } })).toBe('warrior');
    expect(jobDisplayName(NOVICE_ID)).toBe(NOVICE_NAME);
  });

  it('とくぎ・パッシブ・MP 特性が無く、同じ Lv のどの職より素ステが低い', () => {
    expect(skillsForJob(NOVICE_ID, 30)).toEqual([]);
    expect(playerCombatant(NOVICE_ID, 30, 1, 'x').passives).toEqual([]);
    expect(mpGainsFor(NOVICE_ID).traitName).toBeUndefined();
    const n = playerCombatant(NOVICE_ID, 5, 1, 'x');
    const total = (c: typeof n) => c.atk + c.def + c.agi + c.int + c.luk;
    for (const j of JOBS) expect(total(n)).toBeLessThan(total(playerCombatant(j.id, 5, 1, 'x')));
  });

  it('戦闘は始められ、「とくぎ」を送っても たたかう になる', () => {
    const s = startBattle(NOVICE_ID, 1, 1, 'x', 1, 7);
    expect(s.playerSkills).toEqual([]);
    const next = resolveTurn(s, 'skill', 123);
    expect(next.lastEvents.some((e) => e.actor === 'player' && /MP/.test(e.text))).toBe(false);
    expect(next.turn).toBe(1);
  });

  it('職の専用品は着られず、ふつうの品 (ナイフ・ぬののふく) は着られる', () => {
    const jobOnly = EQUIPMENT.find((e) => e.jobOnly)!;
    expect(canEquip(NOVICE_ID, jobOnly)).toBe(false);
    expect(canEquip(NOVICE_ID, EQUIPMENT.find((e) => e.id === 'ar-cloth')!)).toBe(true);
  });

  it('見習いの経験値は、記録の無い最初の職へ引き継ぐ。記録ができたらその職の値だけ', () => {
    expect(heroJobXpOf({ novice: 120 }, NOVICE_ID)).toBe(120);
    expect(heroJobXpOf({ novice: 120 }, 'warrior')).toBe(120);
    expect(heroJobXpOf({ novice: 120, warrior: 200 }, 'warrior')).toBe(200);
    expect(heroJobXpOf({ novice: 120, warrior: 0 }, 'warrior')).toBe(0);
    expect(heroJobXpOf({}, 'warrior')).toBe(0);
    expect(heroJobXpOf(null, 'warrior')).toBe(0);
  });
});
