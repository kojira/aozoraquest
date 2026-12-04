/**
 * **ジョブのせつめい** (D-JOB-GUIDE-001 / D-JOB-GUIDE-002)。つよさ・ギルド・診断の結果・ジョブずかん が同じものを出す。
 *
 * 出すのは **ジョブの特徴だけ**: 役わり (role)・つよみ／よわみ・なかまとの ひとこと (tip)。
 * とくぎ・とくせい・装備は 先の楽しみなので 名前も Lv も出さない (オーナー 2026-11-30)。
 * role/tip にも とくぎや道具の名前を書かない。つよみ・よわみ は JOBS の stats/vit から毎回作る
 * (ジョブエディタで数値を変えても、ここを直さずに せつめいが追いつく)。
 */
import { ARCHETYPES, type Archetype } from './types.js';
import { NOVICE_ID, NOVICE_NAME } from './novice.js';
import { JOBS, JOBS_BY_ID, jobDisplayName, jobTagline } from './jobs.js';
import { BONUS_STAT_LABELS } from './equipment.js';

/** 診断の無い人 (見習い)。id と名前は novice.ts の 1 か所 (戦闘・画面と同じ。D-DIAG-GATE-001)。 */
export const NOVICE_GUIDE_ID = NOVICE_ID;
export type JobGuideId = Archetype | typeof NOVICE_GUIDE_ID;
/** ジョブずかん の並び (16 職 → 見習い)。 */
export const JOB_GUIDE_IDS: readonly JobGuideId[] = [...ARCHETYPES, NOVICE_GUIDE_ID];

export interface JobGuide {
  id: JobGuideId;
  name: string;
  tagline: string | null;
  /** 役わり (1 行)。 */
  role: string;
  /** なかまとの組み方の ひとこと。 */
  tip: string;
  /** 「まもりが とても高い」など (16 職の平均とくらべる)。 */
  strengths: string[];
  weaknesses: string[];
}

const ROLE: Record<Archetype, { role: string; tip: string }> = {
  sage: { role: 'いろいろな属性の じゅもんで 弱点をつく', tip: '回復もできるので、長い戦いで たよりになる' },
  mage: { role: '強い じゅもんで てきを 一気にたおす', tip: 'からだが弱いので、前に立つ仲間と組むと 長もちする' },
  shogun: { role: 'こうげき一本で てきを 切りふせる', tip: 'まもりが弱いので、回復できる仲間がいると 安心' },
  bard: { role: '歌で 仲間を強くし、てきを弱らせる', tip: 'こうげきの強い仲間と組むと、歌の力が いきる' },
  seer: { role: '予言で てきを じわじわ 追いつめる', tip: '予言は 効くまで時間がかかる。前に立つ仲間に 守ってもらおう' },
  poet: { role: 'じぶんを高めて 水の詩で たたかう', tip: 'ひとりでも ねばれる。じゅもんの仲間と組むと 早くたおせる' },
  paladin: { role: '仲間を回復し、守りながら たたかう', tip: '回復が とくい。守りと 回復を まかせられる' },
  explorer: { role: '運と身軽さで なんでも こなす', tip: 'ひとりでも 仲間とでも 動きやすい' },
  warrior: { role: '前に立って 力で おしきる', tip: '足はおそい。すばやい仲間が 先に動いてくれると たすかる' },
  guardian: { role: '前に立って 味方を守る', tip: 'なかなか倒れない。うしろに じゅもんの仲間を おくといい' },
  fighter: { role: 'からくりと しかけで てきを くずす', tip: 'からだが弱いので、前に立つ仲間と組むと 長もちする' },
  artist: { role: '色と幻で てきを まどわす', tip: 'てきを弱らせるのが とくい。こうげきの仲間と組むと いきる' },
  captain: { role: '号令で 仲間みんなを 強くする', tip: '仲間が多いほど 号令が いきる' },
  miko: { role: '仲間みんなを 回復し、支える', tip: '回復が とくい。長い戦いで たよりになる' },
  ninja: { role: 'すばやく動き、毒と急所で しとめる', tip: 'からだが弱いので、回復できる仲間がいると 安心' },
  performer: { role: '運まかせの 大わざで 流れを変える', tip: 'あたれば大きい。まもりの仲間がいると 思いきって 遊べる' },
};

const NOVICE = {
  role: 'まだ ジョブが決まっていない',
  tip: 'きしつしんだんを すると、きみに合った ジョブになって ぐっと強くなる',
  weaknesses: ['どの力も 低い', 'とくぎを 覚えない'],
};

/** 16 職の平均とくらべた倍率で「高い／低い」を決める (平均の 1.25 倍以上 / 0.75 倍以下)。 */
const HIGH = 1.25;
const VERY_HIGH = 1.75;
const LOW = 0.75;
const VERY_LOW = 0.5;
/** つよみ・よわみ は それぞれ 2 つまで (多いと読まれない)。 */
const MAX_POINTS = 2;

const STAT_AXES: ReadonlyArray<{ label: string; of: (id: Archetype) => number }> = [
  ...(['atk', 'def', 'agi', 'int', 'luk'] as const).map((k, i) => ({ label: BONUS_STAT_LABELS[k], of: (id: Archetype) => JOBS_BY_ID[id].stats[i]! })),
  { label: 'たいりょく', of: (id: Archetype) => JOBS_BY_ID[id].vit },
];

function statPoints(id: Archetype): { strengths: string[]; weaknesses: string[] } {
  const ratios = STAT_AXES.map((axis) => {
    const mean = JOBS.reduce((s, j) => s + axis.of(j.id), 0) / JOBS.length;
    return { label: axis.label, r: axis.of(id) / mean };
  });
  const strengths = ratios
    .filter((x) => x.r >= HIGH)
    .sort((a, b) => b.r - a.r)
    .slice(0, MAX_POINTS)
    .map((x) => `${x.label}が ${x.r >= VERY_HIGH ? 'とても高い' : '高い'}`);
  if (strengths.length === 0) strengths.push('力の かたよりが 少ない');
  const weaknesses = ratios
    .filter((x) => x.r <= LOW)
    .sort((a, b) => a.r - b.r)
    .slice(0, MAX_POINTS)
    .map((x) => `${x.label}が ${x.r <= VERY_LOW ? 'とても低い' : '低い'}`);
  return { strengths, weaknesses };
}

/** ジョブ (か見習い) の せつめい。毎回いまのデータから作る (上書き後の数値にも追いつく)。 */
export function jobGuide(id: JobGuideId): JobGuide {
  if (id === NOVICE_GUIDE_ID) {
    return {
      id, name: NOVICE_NAME, tagline: null, role: NOVICE.role, tip: NOVICE.tip,
      strengths: [], weaknesses: NOVICE.weaknesses,
    };
  }
  return {
    id,
    name: jobDisplayName(id),
    tagline: jobTagline(id),
    ...ROLE[id],
    ...statPoints(id),
  };
}
