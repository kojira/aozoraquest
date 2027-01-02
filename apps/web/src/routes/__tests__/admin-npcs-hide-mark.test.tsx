// @vitest-environment jsdom
/** /admin/npcs: 立ち去ったあとの見た目 (hideMark) を選んで保存し、読み直しても残る。本物の読み込みと保存を通す。 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { Agent } from '@atproto/api';
import { setNpcs, type NpcDef } from '@aozoraquest/core';
import { SessionContext } from '@/lib/session';
import { serveAdminPds } from '@/lib/__tests__/admin-pds-stub';
import { AdminNpcs } from '../admin-npcs';

// 地図を丸ごと読み込むので、遅い CI でも待てるようにする。
vi.setConfig({ testTimeout: 30_000 });

const DID = 'did:plc:npcadmin';
const NPC: NpcDef = { id: 'someone', name: 'だれか', x: 300, y: 300, lines: ['やあ'], hideFlags: ['gone'] };
const putRecord = vi.fn();
const agent = { assertDid: DID, com: { atproto: { repo: { putRecord } } } } as unknown as Agent;
const LABEL = '立ち去ったあとの見た目';

/** 保存済みの NPC を読み込んで、その人を開く。 */
async function open(npcs: NpcDef[]) {
  cleanup();
  serveAdminPds(DID, { npcs: { npcs } });
  render(<MemoryRouter><SessionContext.Provider value={{ status: 'signed-in', did: DID, agent }}><AdminNpcs /></SessionContext.Provider></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: /だれか/ }, { timeout: 10_000 }));
}
async function save(): Promise<NpcDef[]> {
  putRecord.mockClear();
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() => expect(putRecord).toHaveBeenCalledTimes(1));
  await screen.findByText(/人を保存した/);
  return putRecord.mock.calls[0]![0].record.npcs;
}

beforeEach(() => {
  vi.stubEnv('VITE_ADMIN_DIDS', DID);
  // jsdom に無い (配置の地図が幅を測るのに使う)。
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  putRecord.mockResolvedValue({});
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); setNpcs(null); });

it('「何も描かない」は保存と読み込みで残り、「黒い跡」に戻すと項目ごと消える', async () => {
  await open([NPC]);
  fireEvent.change(screen.getByLabelText(LABEL), { target: { value: 'none' } });
  const saved = await save();
  expect(saved).toEqual([{ ...NPC, hideMark: 'none' }]);

  await open(saved);
  expect((screen.getByLabelText(LABEL) as HTMLSelectElement).value).toBe('none');
  fireEvent.change(screen.getByLabelText(LABEL), { target: { value: '' } });
  expect(await save()).toEqual([NPC]);
});

it('立ち去るフラグを消すと、見た目の指定も消えて保存できる', async () => {
  await open([{ ...NPC, hideMark: 'none' }]);
  fireEvent.change(screen.getByLabelText(/立ち去るフラグ/), { target: { value: '' } });
  expect(screen.queryByLabelText(LABEL)).toBeNull();
  const { hideFlags: _flags, ...plain } = NPC;
  expect(await save()).toEqual([plain]);
});
