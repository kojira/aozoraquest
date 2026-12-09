// @vitest-environment jsdom
/** 召喚前に確認シートで「今はやめる」/「とじる」を押すと、儀式は始まらず何も記録しない (D-SLM-DECLINE-001, #1110)。 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { Agent } from '@atproto/api';
import { SessionContext } from '@/lib/session';
import { isSlmInstalled } from '@/lib/slm-llm';
import { Spirit } from './spirit';

vi.mock('@/lib/points', async (original) => ({
  ...await original<typeof import('@/lib/points')>(),
  loadPointsState: vi.fn(async () => ({ viaPosts: 12, userMessages: 0, cardDraws: 0, summoned: false, toSummon: 0 })),
  bumpPower: vi.fn(async () => undefined),
}));
vi.mock('@/lib/atproto', async (original) => ({
  ...await original<typeof import('@/lib/atproto')>(),
  getRecord: vi.fn(async () => null),
}));
vi.mock('@/lib/quest-api', () => ({
  listReceivedQuests: vi.fn(async () => []),
  loadCompletionsByUri: vi.fn(async () => new Map()),
}));
vi.mock('@/lib/use-job-xp', () => ({ useJobXp: () => ({ jobXp: null }), xpOfJob: () => null }));
vi.mock('@/lib/slm-llm', () => ({ isSlmEligible: vi.fn(async () => true), isSlmInstalled: vi.fn(async () => false) }));
vi.mock('@/lib/slm-install', () => ({ checkSlmStorage: vi.fn(async () => 'not-enough') }));
vi.mock('@/components/summoning-ritual', () => ({ SummoningRitual: () => <div>召喚の儀式</div> }));

const DID = 'did:plc:test';

afterEach(() => { cleanup(); });

async function openSheet() {
  const createRecord = vi.fn(async () => ({ data: {} }));
  const agent = { assertDid: DID, com: { atproto: { repo: { createRecord } } } } as unknown as Agent;
  render(
    <MemoryRouter>
      <SessionContext.Provider value={{ status: 'signed-in', did: DID, agent }}>
        <Spirit />
      </SessionContext.Provider>
    </MemoryRouter>,
  );
  const button = await screen.findByRole('button', { name: '召喚の儀式を始める' });
  // slmMissing の判定が済むまで待ってから押す (済む前だと確認シートを飛ばして儀式になる)
  await vi.waitFor(() => expect(isSlmInstalled).toHaveBeenCalled());
  await act(async () => { await Promise.resolve(); });
  fireEvent.click(button);
  expect(screen.getByRole('dialog', { name: 'ブルスコンを呼び出す' })).toBeTruthy();
  return createRecord;
}

describe('召喚前の確認シートを断る', () => {
  it('「今はやめる」: シートを閉じるだけで、儀式は出ず createRecord も呼ばない', async () => {
    const createRecord = await openSheet();
    fireEvent.click(screen.getByRole('button', { name: '今はやめる' }));
    expect(screen.queryByRole('dialog', { name: 'ブルスコンを呼び出す' })).toBeNull();
    expect(screen.queryByText('召喚の儀式')).toBeNull();
    expect(createRecord).not.toHaveBeenCalled();
    // あとでまた呼べる
    expect(screen.getByRole('button', { name: '召喚の儀式を始める' })).toBeTruthy();
  });

  it('空きが足りない時の「とじる」も同じく閉じるだけ', async () => {
    const createRecord = await openSheet();
    fireEvent.click(screen.getByRole('button', { name: '呼び出して始める' }));
    fireEvent.click(await screen.findByRole('button', { name: 'とじる' }));
    expect(screen.queryByRole('dialog', { name: 'ブルスコンを呼び出す' })).toBeNull();
    expect(screen.queryByText('召喚の儀式')).toBeNull();
    expect(createRecord).not.toHaveBeenCalled();
  });
});
