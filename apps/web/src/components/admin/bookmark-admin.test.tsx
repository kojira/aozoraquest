// @vitest-environment jsdom
/** 節目の画面 (D-BOOKMARK-001)。データは作り物。 */
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { Agent } from '@atproto/api';

const status = vi.hoisted(() => ({ value: { active: null as { id: string; at: string } | null, hasBackup: true } }));
vi.mock('@/lib/bookmark', () => ({
  listBookmarks: async () => [{ id: 'test-a', name: 'はじめの町', description: 'ためし', level: 3, gearGrade: 1 }],
  bookmarkStatus: async () => status.value,
  applyBookmark: vi.fn(), restoreBookmark: vi.fn(),
}));
import { BookmarkAdmin } from './bookmark-admin';

afterEach(cleanup);

it('控えだけ残っていても、節目にいるとは見せない。印があるときだけ「元のデータに戻す」を出す', async () => {
  const mount = () => render(<BookmarkAdmin agent={{} as Agent} did="did:test:a" />);
  mount();
  await screen.findByRole('button', { name: 'はじめの町に移る' });
  expect(screen.queryByText(/にいます/)).toBeNull();
  expect(screen.queryByRole('button', { name: '元のデータに戻す' })).toBeNull();
  cleanup();
  status.value = { active: { id: 'test-a', at: '' }, hasBackup: true };
  mount();
  await screen.findByRole('button', { name: '元のデータに戻す' });
});
