// @vitest-environment jsdom
/** /admin/interiors: 外側の絵を選んで保存し、送った値に残る (D-CASTLE-002)。本物の読み込みと保存を通す。 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { Agent } from '@atproto/api';
import { encodeWorldMap, setInteriors } from '@aozoraquest/core';
import { SessionContext } from '@/lib/session';
import { serveAdminPds } from '@/lib/__tests__/admin-pds-stub';
import { AdminInteriors } from '../admin-interiors';

// 地図を丸ごと読み込むので、遅い CI でも待てるようにする。
vi.setConfig({ testTimeout: 30_000 });

const DID = 'did:plc:interioradmin';
const putRecord = vi.fn();
const agent = { assertDid: DID, com: { atproto: { repo: { putRecord } } } } as unknown as Agent;

beforeEach(() => { vi.stubEnv('VITE_ADMIN_DIDS', DID); putRecord.mockReset().mockResolvedValue({}); });
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); setInteriors(null, null); });

it('専用パーツのマップだけに選択欄が出て、選んで保存するとそのマップにだけ outside が付く', async () => {
  const gz = Buffer.from(await encodeWorldMap(new Uint8Array(16))).toString('base64');
  const castle = { id: 'castle', name: '城', size: 4, gz, parts: [{ terrain: 'castle-floor', name: '床', walkable: true }, { terrain: 'castle-wall', name: '壁', walkable: false }] };
  const room = { id: 'room', name: 'へや', size: 4, gz };
  serveAdminPds(DID, { interiors: { interiors: [castle, room], gates: [] } });
  render(<MemoryRouter><SessionContext.Provider value={{ status: 'signed-in', did: DID, agent }}><AdminInteriors /></SessionContext.Provider></MemoryRouter>);

  fireEvent.click(await screen.findByRole('button', { name: /へや/ }, { timeout: 10_000 }));
  expect(screen.getByLabelText('内部マップを編集')).toBeTruthy();
  expect(screen.queryByLabelText('外側の絵')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /^城/ }));
  fireEvent.change(screen.getByLabelText('外側の絵'), { target: { value: '1' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await screen.findByText(/2 マップ.*を保存した/);
  await waitFor(() => expect(putRecord).toHaveBeenCalledTimes(1));
  const sent = putRecord.mock.calls[0]![0].record.interiors;
  expect(sent[0]).toMatchObject({ id: 'castle', parts: castle.parts, outside: 1 });
  expect(sent[1]).not.toHaveProperty('outside');
});
