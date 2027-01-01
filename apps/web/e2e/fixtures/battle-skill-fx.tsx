// 戦闘のエフェクト (D-SKILLFX-001) の確認用。本物の戦闘計算 (resolveTurnMulti) で技を 1 回撃った直後のメッセージの列を出す。通信なし。
// ?skill=<とくぎの id> | ?foe=spell|charge で敵の技。enemies / allies は人数。タップで 1 行進む。
import React from 'react';
import { createRoot } from 'react-dom/client';
import { playerCombatant, resolveTurnMulti, setMonsterArts, setMonsterOverrides, SKILLS, skillsForJob, startBattle, type Archetype, type BattleState, type Combatant } from '@aozoraquest/core';
import { TEST_MONSTERS } from '@aozoraquest/core/src/__tests__/helpers/monster-fixture';
import arts from './monster-art.json';
import { WorldBattleControls } from '../../src/components/world-battle-controls';
import '../../src/styles.css';

const params = new URLSearchParams(location.search);
const skill = params.get('skill') ?? 'mage-flame';
const foe = params.get('foe');
setMonsterArts(arts.arts);
const IDS = ['sky-slime', 'grass-slime', 'cave-bat', 'pale-shroom', 'gale-raven'];
setMonsterOverrides([...TEST_MONSTERS, { ...TEST_MONSTERS[0]!, id: 'test-big', artScale: 2.1 }].map((m) => (foe === 'spell' ? { ...m, abilities: ['caster'], abilityParams: { castChance: 1 }, spell: { name: 'ほのおの うず', element: 'fire', min: 8, max: 12, target: 'all' } } : m)) as typeof TEST_MONSTERS);
const BIG = 'test-big'; // 大きい敵 (1 体だけ・画面の真ん中に出る)
const big = params.get('big') === '1';
const JOB = { mage: 'mage', sage: 'sage', seer: 'seer', ninja: 'ninja', poet: 'poet', warrior: 'warrior', paladin: 'paladin', performer: 'performer', shogun: 'shogun', captain: 'captain', miko: 'miko', bard: 'bard', guardian: 'guardian', explorer: 'explorer', artist: 'artist', fighter: 'fighter' } as Record<string, Archetype>;
const job = JOB[skill.split('-')[0]!] ?? 'mage';
const tough = (c: Combatant): Combatant => ({ ...c, hp: 120, maxHp: 180, mp: 90, maxMp: 90, ...(/cleanse|purify$/.test(skill) ? { statuses: [{ id: 'poison' as const, turns: 3, magnitude: 1 }] } : {}) });
const base = startBattle(job, 25, 5, 'ゆうしゃ', 1, 3, 2);
const mates = (['warrior', 'mage', 'miko'] as const).map((a, i) => ({ ...tough(playerCombatant(a, 25, 1, ['カイト', 'ソラ', 'ミオ'][i]!)), job: { archetype: a, level: 25 } }));
const allies = [tough(base.player), ...mates].slice(0, Number(params.get('allies') ?? '4'));
const enemies = ['そらいろスライム', 'すなウサギ', 'もりのコウモリ', 'こけむしゴーレム', 'よぞらカラス'].slice(0, Number(params.get('enemies') ?? '2'))
  .map((name, i) => ({ ...base.monster, name, monsterId: big ? BIG : IDS[i]!, hp: 400, maxHp: 400, mp: 90, maxMp: 90, agi: 1, luk: 0, ...(foe === 'charge' ? { charging: true } : {}) }));
const learned = skillsForJob(job, 25);
const at = learned.findIndex((s) => s.kind === skill);
const before: BattleState = { ...base, player: allies[0]!, allies, enemies, monster: enemies[0]!, monsterId: big ? BIG : IDS[0]!, playerSkills: at >= 0 ? learned : [{ ...learned[0]!, kind: skill as (typeof learned)[0]['kind'] }], lastEvents: [] };
const resolved = resolveTurnMulti(before, foe ? 'guard' : 'skill', Number(params.get('seed') ?? '1'), Math.max(0, at), Number(params.get('target') ?? '0'));
// 見たい技の行だけにする (ほかの仲間・敵の番は出さない)。
const mine = resolved.lastEvents.filter((e) => (foe ? e.fx?.by?.side === 'enemy' : e.fx?.by?.side === 'ally' && e.fx.by.i === 0));
const state: BattleState = { ...resolved, turn: 1, outcome: 'ongoing', lastEvents: mine };
if (mine.length === 0) throw new Error('no fx line');
if (!SKILLS[skill]) throw new Error(`no skill: ${skill}`);

function Battle() {
  const [phase, setPhase] = React.useState<'message' | 'input'>('message');
  return (
    <div style={{ maxWidth: 560, margin: '0 auto', padding: '0.6em 0.5em', background: '#000', minHeight: '100svh', boxSizing: 'border-box' }}>
      <div className="dq-window" style={{ padding: 4 }}>
        <div style={{ position: 'relative', aspectRatio: '1', background: '#3a5' }}>
          <div data-battle-overlay style={{ position: 'absolute', inset: 0, background: 'rgba(8, 10, 16, 0.92)', display: 'flex', flexDirection: 'column', padding: '0.5em', overflow: 'hidden', color: '#fff' }}>
            <WorldBattleControls state={state} prevState={before} phase={phase} busy={false} resultLines={[]} onAdvance={() => setPhase('input')} onCommand={() => {}} />
          </div>
        </div>
      </div>
    </div>
  );
}
// ?hold=1 は、時計を止めて 1 コマずつ撮るとき用 (go が来てから始める)。
const start = () => createRoot(document.getElementById('root')!).render(<Battle />);
if (params.get('hold') === '1') { addEventListener('go', start, { once: true }); document.body.dataset.ready = '1'; } else start();
