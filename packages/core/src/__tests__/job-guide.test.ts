/**
 * ジョブのせつめい (D-JOB-GUIDE-001)。数字・並びはすべて本物のデータから作る (手で写さない)。
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  ARCHETYPES, EQUIPMENT, JOB_MP_TRAITS, JOB_PASSIVE_LEVEL, PASSIVES, canSeeEnemyVitals, canSeeFieldDanger, jobDisplayName, jobKit, jobPassiveId,
  setJobOverrides, skillForJob, skillsForJob, skillTargetsDownAlly,
} from '../index.js';
import { JOB_GUIDE_IDS, NOVICE_GUIDE_ID, jobGuide, skillSummary } from '../job-guide.js';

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

  it('とくぎは キットと同じ並び・同じ Lv (Lv1 は 署名のとくぎ)', () => {
    for (const a of ARCHETYPES) {
      const g = jobGuide(a);
      const expected = [{ name: skillForJob(a).name, level: 1 }, ...jobKit(a).map((k) => ({ name: k.name, level: k.learnAt }))];
      expect(g.skills.map((s) => ({ name: s.name, level: s.level })), a).toEqual(expected);
      // 戦闘が使う列 (skillsForJob) とも名前が一致する
      expect(g.skills.map((s) => s.name), a).toEqual(skillsForJob(a, 99).map((s) => s.name));
      for (const s of g.skills) expect(s.summary, `${a} ${s.name}`).not.toBe('');
    }
  });

  it('とくせい: Lv30 のパッシブ (名前は PASSIVES) と MP のとくせい (JOB_MP_TRAITS の数字)', () => {
    for (const a of ARCHETYPES) {
      const g = jobGuide(a);
      const pid = jobPassiveId(a);
      const passive = g.traits.find((t) => t.level === JOB_PASSIVE_LEVEL);
      if (pid) {
        expect(passive?.name, a).toBe(PASSIVES[pid]!.name);
        expect(passive?.text, a).not.toBe('');
      } else expect(passive, a).toBeUndefined();
      const mp = JOB_MP_TRAITS[a];
      const mpTrait = g.traits.find((t) => t.level === 1);
      if (mp) expect(mpTrait?.text, a).toContain(`MP+${mp.attackGain}`);
      else expect(mpTrait, a).toBeUndefined();
    }
    expect(jobGuide('paladin').traits.find((t) => t.level === 1)?.text).toContain('ときどき');
  });

  it('そうび: 専用ぶきは EQUIPMENT の jobOnly から', () => {
    for (const a of ARCHETYPES) {
      const own = EQUIPMENT.filter((e) => e.jobOnly === a).map((e) => e.name);
      expect(jobGuide(a).gear.exclusive, a).toEqual(own);
      expect(jobGuide(a).gear.kinds.length, a).toBeGreaterThan(0);
    }
    expect(jobGuide('guardian').gear.exclusive).toEqual(['守護者の大盾', '城壁の大盾']);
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

  it('できること: 倒れた仲間を起こせる職は キットから (覚える Lv つき)', () => {
    for (const a of ARCHETYPES) {
      const revive = jobKit(a).find((k) => skillTargetsDownAlly(k.id));
      const line = jobGuide(a).abilities.find((t) => t.includes('倒れた仲間'));
      if (revive) expect(line, a).toBe(`Lv${revive.learnAt}から 倒れた仲間を起こせる（${revive.name}）`);
      else expect(line, a).toBeUndefined();
      expect(jobGuide(a).abilities.some((t) => t.includes('のこりHP')), a).toBe(canSeeEnemyVitals(a));
      expect(jobGuide(a).abilities.some((t) => t.includes('きけん')), a).toBe(canSeeFieldDanger(a));
    }
    expect(jobGuide('miko').abilities).toContain('Lv16から 倒れた仲間を起こせる（目覚めの祈り）');
  });

  it('見習い: とくぎ・とくせい・専用ぶきは無い', () => {
    const g = jobGuide(NOVICE_GUIDE_ID);
    expect(g.skills).toEqual([]);
    expect(g.traits).toEqual([]);
    expect(g.gear.exclusive).toEqual([]);
    expect(g.weaknesses.length).toBeGreaterThan(0);
  });

  it('とくぎの ひとこと は効果から作る', () => {
    expect(skillSummary('revive-prayer')).toBe('倒れた仲間を起こす');
    expect(skillSummary('full-heal-all')).toBe('みかた全員を全回復');
    expect(skillSummary('miko-heal-bell')).toBe('みかた全員を回復');
    expect(skillSummary('parry')).toBe('ぼうぎょして はんげき');
    expect(skillSummary('warrior-thrust')).toBe('てき1体に 2回こうげき');
    expect(skillSummary('mage-flame')).toBe('てき1体に じゅもん（火）');
    expect(skillSummary('miko-sleep-bell')).toBe('てき全体に 眠り');
    expect(skillSummary('captain-charge')).toBe('てき1体に こうげき・みかた全員に 攻撃力上昇');
    expect(skillSummary('mage-freeze')).toBe('てき1体に じゅもん（水）＋素早さ低下');
    expect(skillSummary('bard-discord')).toBe('てき全体に 攻撃力低下と守備力低下');
    expect(skillSummary('gamble')).toBe('てき1体に うんまかせの こうげき');
  });
});
