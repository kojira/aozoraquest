// Isolated browser contract for party HP/MP rows (D-PARTY-ALIGN-001): battle row, field HUD allies, とくぎ・どうぐ lists. No network.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { playerCombatant, setMonsterOverrides, startBattle, type Archetype, type BattleState, type Combatant } from '@aozoraquest/core';
import { BattleAllyRow } from '../../src/components/battle-ally-row';
import { WorldHud } from '../../src/components/world-hud';
import { FieldSkillModal, type FieldMember } from '../../src/components/field-skill-modal';
import { ItemsModal } from '../../src/components/world-item-modals';
import { TEST_MONSTERS } from '@aozoraquest/core/src/__tests__/helpers/monster-fixture';
import '../../src/styles.css';

setMonsterOverrides(TEST_MONSTERS);

const params = new URLSearchParams(location.search);
const long = params.get('names') === 'long';
const names = long ? ['そらいろのたびびと', 'ナツメ', 'とても長い名前のブルースカイ民', 'ソ'] : ['ゆう', 'ナツ', 'カイ', 'ソラ'];
const mate = (archetype: Archetype, name: string, over: Partial<Combatant> = {}): Combatant => ({ ...playerCombatant(archetype, 12, 1, name), job: { archetype, level: 12 }, ...over });
const members: FieldMember[] = [
  { id: 'hero', c: mate('paladin', names[0]!, { hp: 9 }) },
  { id: 'g:1', c: mate('miko', names[1]!) },
  { id: 'g:2', c: mate('warrior', names[2]!, { hp: 7, mp: 3 }) },
  { id: 'g:3', c: mate('mage', names[3]!, { hp: 0 }) },
];

function View() {
  const view = params.get('view') ?? 'battle';
  if (view === 'battle') {
    const base = startBattle('paladin', 12, 12, names[0]!, 1, 3, 2);
    const allies = members.map((m) => m.c);
    const s: BattleState = { ...base, player: allies[0]!, allies, enemies: [base.monster], turn: 1, lastEvents: [] };
    return <div style={{ maxWidth: 560, margin: '0 auto', padding: '0.6em 0.5em', background: '#000', minHeight: '100svh', boxSizing: 'border-box' }}>
      <div style={{ position: 'relative', aspectRatio: '1', background: 'rgba(8, 10, 16, 0.92)', padding: '0.5em' }}><BattleAllyRow state={s} /></div>
    </div>;
  }
  if (view === 'hud') {
    return <div style={{ maxWidth: 560, margin: '0 auto', padding: '0.6em 0.5em', background: '#000', minHeight: '100svh', boxSizing: 'border-box' }}>
      <div style={{ position: 'relative', aspectRatio: '1', background: '#3a5' }}>
        <WorldHud hp={members[0]!.c.hp} maxHp={members[0]!.c.maxHp} mp={members[0]!.c.mp} maxMp={members[0]!.c.maxMp} power={12} locationLabel="🏘 はじまりの村" allies={members.slice(1)} />
      </div>
    </div>;
  }
  if (view === 'skill') return <FieldSkillModal members={members} onClose={() => {}} cast={async () => ({ casterName: '', skillName: '', healed: [] })} />;
  return <ItemsModal herbStock={2} tonicStock={1} featherStock={0} canUse onUseHerb={() => {}} onUseTonic={() => {}} onUseFeather={() => {}} onClose={() => {}} members={members} onUseOnAlly={async () => ''} />;
}

createRoot(document.getElementById('root')!).render(<View />);
