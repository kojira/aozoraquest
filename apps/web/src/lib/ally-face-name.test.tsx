// @vitest-environment jsdom
/** なまえのふだ で改名した仲間は、どの画面でも元の名前の顔のまま (D-ALLYFACE-001)。 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { playerCombatant, type HeroClass, type PartyRecruit } from '@aozoraquest/core';
import { AllyFace } from '@/components/ally-face/ally-face';
import { PartyGearModal } from '@/components/party-gear-modal';
import { PartyMemberList } from '@/components/party-modal';
import { partyStatusTargets, StatusModal, type HeroStatus } from '@/components/status-modal';
import { WorldHud } from '@/components/world-hud';
import { fieldMembers } from '@/lib/use-field-heal';
import type { ServerParty } from '@/lib/world-server';

afterEach(cleanup);
const markup = (name: string, archetype: HeroClass, size: number) => renderToStaticMarkup(<AllyFace name={name} archetype={archetype} size={size} />);

describe('改名した仲間の顔は元の名前のまま', () => {
  const OBORO: PartyRecruit = { id: 'g:2027-01-01:g:0:1', name: 'オボロ', archetype: 'warrior', star: 2, minLevel: 1, line: 'よろしく。', xp: 0 };
  const party: ServerParty = { ids: [OBORO.id], members: [OBORO], names: { [OBORO.id]: 'ミズキ' } };
  const faceOf = (size: number) => { const d = document.createElement('div'); d.innerHTML = markup('オボロ', 'warrior', size); return d.querySelector('svg')!.innerHTML; };
  const combat = playerCombatant('mage', 7, 1, 'ゆうしゃ');
  const hero: HeroStatus = { name: 'ゆうしゃ', avatarUrl: null, archetype: 'mage', jobLv: 7, jobXp: 0, combat, combatBase: combat, hp: null, mp: null, gear: {} };

  it('なかまの一覧', () => {
    const { container } = render(<PartyMemberList party={party} jobLevel={7} />);
    expect(container.textContent).toContain('ミズキ');
    expect(container.innerHTML).toContain(faceOf(28));
  });
  it('つよさ (本人の絵と「だれの？」)', () => {
    render(<StatusModal hero={hero} allies={partyStatusTargets(party, 7)} initial={OBORO.id} onClose={() => {}} />);
    const box = screen.getByRole('dialog', { name: 'ミズキの つよさ' });
    expect(box.innerHTML).toContain(faceOf(44));
    expect(within(box).getByRole('radiogroup', { name: 'だれの？' }).innerHTML).toContain(faceOf(18));
  });
  it('そうびの「だれの？」', () => {
    render(<PartyGearModal archetype="mage" heroName="ゆうしゃ" pieces={[]} refs={{}} party={party} jobLevel={7} onEquip={() => {}} onUnequip={() => {}} onDiscard={() => {}} saveAllyGear={async () => {}} onClose={() => {}} />);
    const who = screen.getByRole('radiogroup', { name: 'だれの？' });
    expect(who.innerHTML).toContain(faceOf(18));
  });
  it('HUD', () => {
    const allies = fieldMembers(combat, { archetype: 'mage', level: 7 }, null, party).slice(1);
    const { container } = render(<WorldHud hp={1} maxHp={1} mp={1} maxMp={1} locationLabel={null} allies={allies} />);
    expect(container.textContent).toContain('ミズキ');
    expect(container.innerHTML).toContain(faceOf(12));
  });
});
