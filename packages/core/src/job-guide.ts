/**
 * **ジョブのせつめい** (D-JOB-GUIDE-001)。つよさ・ギルド・診断の結果・ジョブずかん が同じものを出す。
 *
 * 手で書くのは「役わり (role)」「なかまへの ひとこと (tip)」と、Lv30 パッシブの効き目の言葉だけ。
 * つよみ・よわみ・とくぎ (覚える Lv)・とくせい・そうび・できること は **本物のデータから毎回作る**
 * (JOBS の stats/vit、JOB_KITS、PASSIVES、JOB_MP_TRAITS、EQUIPMENT の jobOnly、JOB_EQUIP_KINDS)。
 * ジョブエディタで数値を変えても、とくぎを足しても、ここを直さずに せつめいが追いつく。
 */
import { ARCHETYPES, type Archetype } from './types.js';
import { NOVICE_ID, NOVICE_NAME } from './novice.js';
import { JOBS, JOBS_BY_ID, canSeeEnemyVitals, canSeeFieldDanger, jobDisplayName, jobTagline } from './jobs.js';
import { JOB_MP_TRAITS, JOB_PASSIVE_LEVEL, jobKit, jobPassiveId, skillForJob } from './battle-job-skills.js';
import { SKILLS, type SkillEffect } from './skills.js';
import { PASSIVES, STATUS_REGISTRY } from './statuses.js';
import { ELEMENT_LABELS } from './elements.js';
import { BONUS_STAT_LABELS, EQUIPMENT, JOB_EQUIP_KINDS, type EquipKind } from './equipment.js';
import { skillTargetsDownAlly } from './revive.js';
import type { SkillTarget } from './combat-target.js';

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
  /** 覚えるとくぎ (Lv1 は署名のとくぎ)。 */
  skills: Array<{ name: string; level: number; summary: string }>;
  /** とくせい (MP のとくせいは Lv1、パッシブは Lv30)。 */
  traits: Array<{ name: string; level: number; text: string }>;
  /** 回復できる・倒れた仲間を起こせる・てきの のこりHP が見える など。 */
  abilities: string[];
  gear: { exclusive: string[]; kinds: string[] };
}

const ROLE: Record<Archetype, { role: string; tip: string }> = {
  sage: { role: 'いろいろな属性の じゅもんで 弱点をつく', tip: '回復も覚えるので、長い戦いで たよりになる' },
  mage: { role: '強い じゅもんで てきを 一気にたおす', tip: 'からだが弱いので、前に立つ仲間と組むと 長もちする' },
  shogun: { role: 'こうげき一本で てきを 切りふせる', tip: 'まもりが弱いので、回復できる仲間がいると 安心' },
  bard: { role: '歌で 仲間を強くし、てきを弱らせる', tip: 'こうげきの強い仲間と組むと、歌の力が いきる' },
  seer: { role: '予言で てきを じわじわ 追いつめる', tip: '予言は 効くまで時間がかかる。前に立つ仲間に 守ってもらおう' },
  poet: { role: 'じぶんを高めて 水の詩で たたかう', tip: 'ひとりでも ねばれる。じゅもんの仲間と組むと 早くたおせる' },
  paladin: { role: '仲間を回復し、守りながら たたかう', tip: '聖騎士がいると、回復と 倒れた仲間を起こすのを まかせられる' },
  explorer: { role: '運と身軽さで なんでも こなす', tip: 'ひとりでも 仲間とでも 動きやすい' },
  warrior: { role: '前に立って 力で おしきる', tip: '足はおそい。すばやい仲間が 先に動いてくれると たすかる' },
  guardian: { role: '前に立って 味方を守る', tip: 'なかなか倒れない。うしろに じゅもんの仲間を おくといい' },
  fighter: { role: 'からくりと しかけで てきを くずす', tip: 'からだが弱いので、前に立つ仲間と組むと 長もちする' },
  artist: { role: '色と幻で てきを まどわす', tip: 'てきを弱らせるのが とくい。こうげきの仲間と組むと いきる' },
  captain: { role: '号令で 仲間みんなを 強くする', tip: '仲間が多いほど 号令が いきる' },
  miko: { role: '仲間みんなを 回復し、支える', tip: '巫女がいると、倒れた仲間を起こせる' },
  ninja: { role: 'すばやく動き、毒と急所で しとめる', tip: 'からだが弱いので、回復できる仲間がいると 安心' },
  performer: { role: '運まかせの 大わざで 流れを変える', tip: 'あたれば大きい。まもりの仲間がいると 思いきって 遊べる' },
};

const NOVICE = {
  role: 'まだ ジョブが決まっていない',
  tip: 'きしつしんだんを すると、きみに合った ジョブになって ぐっと強くなる',
  weaknesses: ['どの力も 低い', 'とくぎを 覚えない'],
  kinds: ['だれでも使える ぶき・ふく'],
};

/** Lv30 パッシブの効き目 (効果は関数なのでデータから言葉にできない。PASSIVES の id ごと)。 */
const PASSIVE_TEXT: Record<string, string> = {
  'warrior-blademaster': '会心が 出やすくなる',
  'mage-barrier': 'うけるダメージが いつも へる',
  kubikari: '格下のてきを ときどき 一撃でたおす',
  'captain-command': 'こうげきと まもりが いつも 上がる',
  'seer-omniscience': 'こうげきを よけやすくなる',
  'explorer-instinct': 'こうげきを よけやすくなる',
  'poet-muse': 'じぶんを強めている間、ダメージが 上がる',
  'shogun-overlord': '1回の戦いで 1度だけ、倒れるこうげきを HP1で耐えて はねかえす',
  'guardian-immovable': '1回の戦いで 1度だけ、倒れるこうげきを HP1で耐える',
  'sage-insight': '弱点の属性をつくと、さらにダメージが 上がる',
  'artist-aesthete': '状態異常の てきに ダメージが 上がる',
  'bard-encore': 'じぶんの歌が 1ターン長く 続く',
  'paladin-purity': 'じゅもんを ときどき はねかえす',
  'fighter-inventor': 'とくぎの MPが へる',
  'miko-intuition': 'ドロップが 出やすくなり、とくぎの MPが へる',
};

/** 装備の種類の呼び名 (ジョブのせつめい用)。common/cloth/charm/exclusive は全員か専用なので出さない。 */
const EQUIP_KIND_NAMES: Partial<Record<EquipKind, string>> = {
  sword: 'つるぎ',
  axe: 'おの',
  dagger: 'たんけん',
  staff: 'つえ',
  lucky: 'うんの どうぐ',
  shield: 'たて',
  heavy: 'おもい よろい',
  light: 'かるい ふく',
  robe: 'ローブ',
};

const TARGET_NAMES: Record<SkillTarget, string> = {
  self: 'じぶん',
  oneEnemy: 'てき1体',
  allEnemies: 'てき全体',
  oneAlly: 'みかた1人',
  allAllies: 'みかた全員',
  oneDownAlly: '倒れた仲間',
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

const DAMAGE_STAT_NAMES: Record<string, string> = { def: 'まもり', agi: 'すばやさ', int: 'かしこさ', luk: 'うん' };

/** 効果 1 つを ことばに (対象と中身を分けて返す。同じ対象の状態は まとめる)。 */
function effectPhrase(e: SkillEffect): { target: string; what: string; status?: boolean } {
  switch (e.kind) {
    case 'damage': {
      const by = DAMAGE_STAT_NAMES[e.stat] && !e.gamble ? `${DAMAGE_STAT_NAMES[e.stat]}で ` : '';
      const how = e.gamble ? 'うんまかせの こうげき' : `${(e.hits ?? 1) > 1 ? `${e.hits}回` : ''}こうげき`;
      const plus = e.inflict ? `＋${STATUS_REGISTRY[e.inflict.status].name}` : '';
      const el = e.element ? `（${ELEMENT_LABELS[e.element]}）` : '';
      const scale = e.scaleBy === 'missingHpRatio' ? '（HPが へるほど 強い）' : '';
      return { target: TARGET_NAMES[e.target ?? 'oneEnemy'], what: `${by}${how}${plus}${el}${scale}` };
    }
    case 'fixedDamage': {
      const el = e.element ? `（${ELEMENT_LABELS[e.element]}）` : '';
      const scale = e.scaleBy === 'buffCount' ? '（じぶんを強めているほど 強い）' : '';
      return { target: TARGET_NAMES[e.target ?? 'oneEnemy'], what: `じゅもん${el}${scale}` };
    }
    case 'heal': {
      const t = e.target ?? 'self';
      if (t === 'oneDownAlly') return { target: '', what: '倒れた仲間を起こす' };
      return { target: TARGET_NAMES[t], what: (e.ratio ?? 0) >= 1 ? '全回復' : '回復' };
    }
    case 'cleanse':
      return { target: TARGET_NAMES[e.target], what: '状態異常を なおす' };
    case 'restoreMp':
      return { target: '', what: 'MPを回復' };
    case 'recoil':
      return { target: '', what: 'じぶんも すこし ダメージ' };
    case 'status':
      return { target: TARGET_NAMES[e.target === 'enemy' ? 'oneEnemy' : e.target], what: STATUS_REGISTRY[e.status].name, status: true };
  }
}

/** とくぎ 1 つの ひとこと (SKILLS の効果から作る)。例「みかた全員を回復」「てき1体に じゅもん（水）＋素早さ低下」。
 *  同じ相手への効果は 1 つにまとめる (状態どうしは「と」、ほかは「＋」)。 */
export function skillSummary(kind: string): string {
  const def = SKILLS[kind];
  if (!def) return '';
  const segments: Array<{ target: string; join: 'に ' | 'を' | ''; text: string; lastStatus: boolean }> = def.parry
    ? [{ target: '', join: '', text: 'ぼうぎょして はんげき', lastStatus: false }]
    : [];
  for (const e of def.effects) {
    const p = effectPhrase(e);
    const prev = segments[segments.length - 1];
    if (prev && p.target && prev.target === p.target && prev.join === 'に ') {
      prev.text += `${p.status && prev.lastStatus ? 'と' : '＋'}${p.what}`;
      prev.lastStatus = !!p.status;
      continue;
    }
    segments.push({ target: p.target, join: !p.target ? '' : e.kind === 'heal' ? 'を' : 'に ', text: p.what, lastStatus: !!p.status });
  }
  return segments.map((s) => `${s.target}${s.join}${s.text}`).join('・');
}

function skillsOf(id: Archetype): JobGuide['skills'] {
  const sig = skillForJob(id);
  return [
    { name: sig.name, level: 1, summary: skillSummary(sig.kind) },
    ...jobKit(id).map((k) => ({ name: k.name, level: k.learnAt, summary: skillSummary(k.id) })),
  ];
}

function traitsOf(id: Archetype): JobGuide['traits'] {
  const out: JobGuide['traits'] = [];
  const mp = JOB_MP_TRAITS[id];
  if (mp?.name) {
    const often = mp.chance !== undefined ? 'ときどき（うんで 上がる）、' : '';
    out.push({ name: mp.name, level: 1, text: `${often}たたかうと MP+${mp.attackGain}・ぼうぎょで MP+${mp.guardGain}（主人公のとき）` });
  }
  const pid = jobPassiveId(id);
  const passive = pid ? PASSIVES[pid] : undefined;
  if (pid && passive) out.push({ name: passive.name, level: JOB_PASSIVE_LEVEL, text: PASSIVE_TEXT[pid] ?? '' });
  return out;
}

function abilitiesOf(id: Archetype): string[] {
  const out: string[] = [];
  const kit = jobKit(id);
  const heal = kit.find((k) => SKILLS[k.id]?.effects.some((e) => e.kind === 'heal' && (e.target === 'oneAlly' || e.target === 'allAllies')));
  if (heal) out.push(`Lv${heal.learnAt}から 仲間を回復できる（${heal.name}）`);
  const revive = kit.find((k) => skillTargetsDownAlly(k.id));
  if (revive) out.push(`Lv${revive.learnAt}から 倒れた仲間を起こせる（${revive.name}）`);
  if (canSeeEnemyVitals(id)) out.push('戦いで てきの のこりHPが 見える');
  if (canSeeFieldDanger(id)) out.push('フィールドの きけんと よく出る てきが 見える');
  return out;
}

function gearOf(id: Archetype): JobGuide['gear'] {
  return {
    exclusive: EQUIPMENT.filter((e) => e.jobOnly === id).map((e) => e.name),
    kinds: JOB_EQUIP_KINDS[id].flatMap((k) => (EQUIP_KIND_NAMES[k] ? [EQUIP_KIND_NAMES[k]!] : [])),
  };
}

/** ジョブ (か見習い) の せつめい。毎回いまのデータから作る (上書き後の数値にも追いつく)。 */
export function jobGuide(id: JobGuideId): JobGuide {
  if (id === NOVICE_GUIDE_ID) {
    return {
      id, name: NOVICE_NAME, tagline: null, role: NOVICE.role, tip: NOVICE.tip,
      strengths: [], weaknesses: NOVICE.weaknesses, skills: [], traits: [], abilities: [],
      gear: { exclusive: [], kinds: NOVICE.kinds },
    };
  }
  return {
    id,
    name: jobDisplayName(id),
    tagline: jobTagline(id),
    ...ROLE[id],
    ...statPoints(id),
    skills: skillsOf(id),
    traits: traitsOf(id),
    abilities: abilitiesOf(id),
    gear: gearOf(id),
  };
}
