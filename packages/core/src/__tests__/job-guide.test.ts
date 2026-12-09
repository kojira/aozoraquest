/**
 * ジョブのせつめい (D-JOB-GUIDE-001 / D-JOB-GUIDE-002)。ジョブの特徴だけ (役わり・つよみ/よわみ・なかまとの ひとこと)。
 * とくぎ・とくせい・装備の名前は 先の楽しみなので 出さない (オーナー 2026-11-30)。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { ARCHETYPES, EQUIPMENT, JOB_MP_TRAITS, jobKit, PASSIVES, jobDisplayName, setJobOverrides, skillForJob } from '../index.js';
import { JOB_GUIDE_IDS, NOVICE_GUIDE_ID, jobGuide } from '../job-guide.js';

afterEach(() => setJobOverrides(null));

describe('ジョブのせつめい (D-JOB-GUIDE-001)', () => {
  it('16 職＋見習い の せつめいが作れる (役わり・ひとことは空でない)', () => {
    expect(JOB_GUIDE_IDS).toEqual([...ARCHETYPES, NOVICE_GUIDE_ID]);
    for (const id of JOB_GUIDE_IDS) {
      const g = jobGuide(id);
      expect(g.role, id).not.toBe('');
      expect(g.tip, id).not.toBe('');
      expect(g.name, id).not.toBe('');
    }
    expect(jobGuide('miko').name).toBe(jobDisplayName('miko'));
    expect(jobGuide(NOVICE_GUIDE_ID).name).toBe('見習い');
  });

  it('つよみ・よわみは 本物のステータスから (上書きすると変わる)', () => {
    expect(jobGuide('guardian').strengths.join()).toContain('まもり');
    expect(jobGuide('guardian').weaknesses.join()).toContain('すばやさ');
    expect(jobGuide('shogun').strengths.join()).toContain('こうげき');
    expect(jobGuide('shogun').weaknesses.join()).toContain('まもり');
    expect(jobGuide('mage').strengths.join()).toContain('かしこさ');
    // 16 職すべてに つよみ か よわみ の少なくとも 1 つ
    for (const a of ARCHETYPES) expect(jobGuide(a).strengths.length + jobGuide(a).weaknesses.length, a).toBeGreaterThan(0);
    // ジョブの数値を上書きすると、せつめいも それに合わせて変わる
    setJobOverrides([{ id: 'guardian', stats: [24, 6, 43, 15, 12] }]);
    expect(jobGuide('guardian').strengths.join()).toContain('すばやさ');
    expect(jobGuide('guardian').weaknesses.join()).toContain('まもり');
  });
});

describe('ジョブのせつめいは 先を見せない (D-JOB-GUIDE-002)', () => {
  /** 先の楽しみになる名前: とくぎ (署名・キット)・Lv30 とくせい・MP のとくせい・装備。 */
  const spoilers = [
    ...ARCHETYPES.flatMap((a) => [skillForJob(a).name, ...jobKit(a).map((k) => k.name)]),
    ...Object.values(PASSIVES).map((p) => p.name),
    ...Object.values(JOB_MP_TRAITS).flatMap((t) => (t?.name ? [t.name] : [])),
    ...EQUIPMENT.map((e) => e.name),
  ].filter((n) => n.length >= 2);

  it('役わり・つよみ/よわみ・ひとこと だけ (とくぎ・とくせい・できること・そうび の欄は無い)', () => {
    for (const id of JOB_GUIDE_IDS) {
      expect(Object.keys(jobGuide(id)).sort(), id).toEqual(['id', 'name', 'role', 'strengths', 'tagline', 'tip', 'weaknesses']);
    }
  });

  it('どのジョブの せつめいにも とくぎ・とくせい・装備の名前が 1 つも入らない', () => {
    expect(spoilers).toContain('目覚めの祈り');
    expect(spoilers).toContain('守護者の大盾');
    for (const id of JOB_GUIDE_IDS) {
      const g = jobGuide(id);
      // tagline は 診断などでも出る ジョブの 合いことば (jobs.ts)。せつめいが書く文だけを見る。
      const text = [g.role, g.tip, ...g.strengths, ...g.weaknesses].join('\n');
      for (const n of spoilers) expect(text.includes(n), `${id}: ${n}`).toBe(false);
      // 覚える Lv も出さない
      expect(text, id).not.toMatch(/Lv\d/);
    }
  });
});
