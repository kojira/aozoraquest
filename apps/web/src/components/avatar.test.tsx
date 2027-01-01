// @vitest-environment jsdom
/** 写真のある人の顔 (D-ALLYFACE-001)。つよさ は写真とジョブの色の輪だけ、ほかの画面 (Avatar) は装備の飾りつき。 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { playerCombatant } from '@aozoraquest/core';
import { Avatar, FaceIcon } from './avatar';
import { StatusModal } from './status-modal';

afterEach(cleanup);

describe('写真のある人', () => {
  const combat = playerCombatant('paladin', 7, 1, 'ゆうしゃ');
  it('つよさ は写真とジョブの色の輪だけ (字にかかる飾りは無い)', () => {
    render(<StatusModal hero={{ name: 'ゆうしゃ', avatarUrl: 'https://example.invalid/a.jpg', archetype: 'paladin', jobLv: 7, jobXp: 0, combat, combatBase: combat, hp: null, mp: null, gear: {} }} allies={[]} onClose={() => {}} />);
    const face = screen.getByRole('dialog', { name: 'つよさ' }).querySelector<HTMLElement>('[data-job-ring]')!;
    expect(face.querySelector('img')).not.toBeNull();
    expect(face.querySelector('svg')).toBeNull();
    // 輪 (外側に 4px) を入れて 44px におさまる
    expect([face.style.width, face.style.margin]).toEqual(['36px', '4px']);
  });
  it('Avatar は写真のまわりに装備の飾りが付く。写真が無ければ絵だけ', () => {
    const photo = render(<Avatar src="https://example.invalid/a.jpg" archetype="paladin" size={44} />).container;
    expect(photo.querySelectorAll('svg')).toHaveLength(2); // 剣と盾
    const drawn = render(<Avatar archetype="paladin" size={44} />).container;
    expect(drawn.querySelectorAll('svg')).toHaveLength(1);
    expect(drawn.querySelector('[data-job-face="paladin"]')).not.toBeNull();
  });
  it('FaceIcon は写真があれば写真', () => {
    const { container } = render(<FaceIcon src="https://example.invalid/a.jpg" archetype="mage" />);
    expect(container.querySelector('svg')).toBeNull();
  });
});
