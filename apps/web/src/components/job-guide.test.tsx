// @vitest-environment jsdom
/**
 * ジョブのせつめい (D-JOB-GUIDE-001 / D-JOB-GUIDE-002)。つよさ (主人公・仲間)・ギルドの候補・ジョブずかん で、core の jobGuide と同じ中身が出る。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { EQUIPMENT, jobGuide, jobKit, playerCombatant, skillForJob, xpForAllyLevel, type NpcDef, type PartyRecruit, type RecruitCandidate } from '@aozoraquest/core';
import { partyStatusTargets, StatusModal, type HeroStatus } from './status-modal';
import { GuildPartyModal } from './guild-party-modal';
import { JobGuideBookModal } from './job-guide';
import type { ServerParty } from '@/lib/world-server';

afterEach(cleanup);

const MIO: PartyRecruit = { id: 'g:m', name: 'ミオ', archetype: 'miko', star: 2, minLevel: 5, line: 'ミオです。', xp: xpForAllyLevel('miko', 9) };
const SORA: RecruitCandidate = { id: 'g:s', name: 'ソラ', archetype: 'mage', star: 3, level: 12, minLevel: 12, line: 'ソラです。' };
const GUILD: NpcDef = { id: 'g', name: 'うけつけ', x: 1, y: 1, lines: ['やあ'], guildReception: true };
const HERO: HeroStatus = { name: 'ゆうしゃ', avatarUrl: null, archetype: 'guardian', jobLv: 7, jobXp: 0, combat: playerCombatant('guardian', 7, 1, ''), combatBase: playerCombatant('guardian', 7, 1, ''), hp: null, mp: null, gear: {} };

const guideBox = () => screen.getByRole('dialog', { name: 'ジョブの せつめい' });
/** せつめいの窓に、そのジョブの 役わり・ひとこと が出ていて、とくぎ・専用ぶきの名前は出ない (D-JOB-GUIDE-002)。 */
function expectGuide(box: HTMLElement, id: Parameters<typeof jobGuide>[0]) {
  const g = jobGuide(id);
  const view = box.querySelector(`[data-job-guide="${id}"]`);
  expect(view).not.toBeNull();
  expect(view!.textContent).toContain(g.role);
  expect(view!.textContent).toContain(g.tip);
  if (id === 'novice') return;
  for (const n of [skillForJob(id).name, ...jobKit(id).map((k) => k.name), ...EQUIPMENT.filter((e) => e.jobOnly === id).map((e) => e.name)]) {
    expect(view!.textContent, n).not.toContain(n);
  }
  for (const title of ['おぼえる とくぎ', 'とくせい', 'できること', 'そうび']) expect(view!.textContent, title).not.toContain(title);
}

describe('ジョブの せつめい (D-JOB-GUIDE-001)', () => {
  it('つよさ: 主人公の「ジョブの せつめい」→ 主人公の職。仲間に切りかえると 仲間の職。とじると つよさに戻る', () => {
    const party: ServerParty = { ids: [MIO.id], members: [MIO] };
    const onClose = vi.fn();
    render(<StatusModal hero={HERO} allies={partyStatusTargets(party, 7)} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'ゆうしゃの ジョブの せつめい' }));
    expectGuide(guideBox(), 'guardian');
    // Escape は せつめいだけを閉じる
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'ジョブの せつめい' })).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('radio', { name: 'ミオ' }));
    fireEvent.click(screen.getByRole('button', { name: 'ミオの ジョブの せつめい' }));
    expectGuide(guideBox(), 'miko');
    // 外側を押しても せつめいだけを閉じる
    fireEvent.click(guideBox());
    expect(screen.queryByRole('dialog', { name: 'ジョブの せつめい' })).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('ギルド: 候補の「？」で その候補の職の せつめい', async () => {
    render(<GuildPartyModal guild={GUILD} jobLevel={6} load={async () => ({ party: { ids: [] }, flags: ['futaba_letter_done'] })} save={vi.fn()}
      candidates={async () => ({ day: '2026-11-05', candidates: [SORA], power: 3, rerollPower: 5 })} reroll={vi.fn()} onClose={vi.fn()} />);
    await act(async () => {});
    const q = screen.getByRole('button', { name: 'ソラの ジョブの せつめい' });
    expect(q.textContent).toBe('？');
    fireEvent.click(q);
    expectGuide(guideBox(), 'mage');
  });

  it('ジョブずかん: 16 職＋見習い が並び、押すと せつめい・もどる で一覧', () => {
    render(<JobGuideBookModal onClose={vi.fn()} />);
    const box = screen.getByRole('dialog', { name: 'ジョブずかん' });
    expect(within(box).getAllByRole('button').filter((b) => b.textContent !== 'とじる')).toHaveLength(17);
    fireEvent.click(within(box).getByRole('button', { name: new RegExp(`^見習い`) }));
    expect(box.textContent).toContain(jobGuide('novice').tip);
    fireEvent.click(within(box).getByRole('button', { name: 'もどる' }));
    fireEvent.click(within(box).getByRole('button', { name: new RegExp(`^${jobGuide('paladin').name}`) }));
    expectGuide(box, 'paladin');
  });
});
