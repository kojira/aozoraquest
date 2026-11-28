// Isolated browser contract for the production components (D-JOB-GUIDE-001 ジョブのせつめい); no network or player state writes.
import { createRoot } from 'react-dom/client';
import { playerCombatant, xpForAllyLevel, type DiagnosisResult, type NpcDef, type PartyRecruit, type RecruitCandidate } from '@aozoraquest/core';
import { partyStatusTargets, StatusModal, type HeroStatus } from '../../src/components/status-modal';
import { GuildPartyModal } from '../../src/components/guild-party-modal';
import { JobGuideBookModal } from '../../src/components/job-guide';
import { ResultView } from '../../src/routes/me';
import type { ServerParty } from '../../src/lib/world-server';
import '../../src/styles.css';

const MIO: PartyRecruit = { id: 'g:m', name: 'ミオ', archetype: 'miko', star: 2, minLevel: 1, line: 'よろしく。', xp: xpForAllyLevel('miko', 9) };
const party: ServerParty = { ids: [MIO.id], members: [MIO] };
const gear = { weapon: { id: 'wp-club', level: 1 } };
const HERO: HeroStatus = { name: 'ゆうしゃ', avatarUrl: null, archetype: 'guardian', jobLv: 7, jobXp: 0, combat: playerCombatant('guardian', 7, 1, '', undefined, undefined, gear), combatBase: playerCombatant('guardian', 7, 1, ''), hp: null, mp: null, gear };
const GUILD: NpcDef = { id: 'g', name: 'うけつけ', x: 1, y: 1, lines: ['やあ'], guildReception: true };
const cand = (id: string, name: string, archetype: RecruitCandidate['archetype'], level: number): RecruitCandidate => ({ id, name, archetype, star: 2, level, minLevel: 1, line: 'よろしくね。いっしょに いこう。' });
const CANDS = [cand('c:1', 'ソラ', 'mage', 6), cand('c:2', 'ハヤテ', 'ninja', 5), cand('c:3', 'アカネ', 'paladin', 7)];
const RESULT: DiagnosisResult = {
  archetype: 'miko', rpgStats: { atk: 20, def: 60, agi: 30, int: 35, luk: 90 },
  cognitiveScores: { Fe: 90, Si: 70, Ne: 40, Ti: 30, Ni: 35, Se: 45, Fi: 50, Te: 40 }, confidence: 'high', analyzedPostCount: 200, analyzedAt: '2026-11-28T00:00:00Z',
};

const view = new URLSearchParams(location.search).get('view') ?? 'status';
function App() {
  if (view === 'guild') return <GuildPartyModal guild={GUILD} jobLevel={6} load={async () => ({ party: { ids: [] }, flags: ['futaba_letter_done'] })} save={async () => ({ party: { ids: [] }, power: 0 })} candidates={async () => ({ day: '2026-11-28', candidates: CANDS, power: 3, rerollPower: 5 })} reroll={async () => ({ day: '2026-11-28', candidates: CANDS, power: 3, rerollPower: 5 })} onClose={() => {}} />;
  if (view === 'book') return <JobGuideBookModal onClose={() => {}} />;
  if (view === 'result') return <main style={{ padding: '0.8em' }}><ResultView result={RESULT} jobXp={0} onRerun={() => {}} /></main>;
  return <StatusModal hero={HERO} allies={partyStatusTargets(party, 7)} onClose={() => {}} />;
}
createRoot(document.getElementById('root')!).render(<App />);
