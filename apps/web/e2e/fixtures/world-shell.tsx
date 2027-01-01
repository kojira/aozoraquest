// Test entry only: real AppShell (header/footer) + real World at /world, isolated PDS transport.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { jsonToLex, type Agent } from '@atproto/api';
import { SessionContext } from '../../src/lib/session';
import { AppShell } from '../../src/components/app-shell';
import { World } from '../../src/routes/world';
import { Settings } from '../../src/routes/settings';
import { DebugBookmark } from '../../src/routes/debug-bookmark';
import '../../src/styles.css';
import { serveAdminPdsFrom } from './admin-pds';

async function repoCall(op: string, params: unknown) {
  const response = await fetch('/fixture-pds', { method: 'POST', body: JSON.stringify({ op, params }) });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error), { name: data.error === 'RecordNotFound' ? 'RecordNotFoundError' : 'Error' });
  return { data: jsonToLex(data) };
}
const agent = {
  assertDid: 'did:plc:tutorial',
  // 投稿 (羽ペン D-WORLD-POST-001): createRecord と uploadBlob も同じ fixture の口へ。facet の解決はしない。
  post: (record: Record<string, unknown>) => repoCall('put', { repo: 'did:plc:tutorial', collection: 'app.bsky.feed.post', record: { ...record, $type: 'app.bsky.feed.post' } }).then((r) => r.data),
  uploadBlob: async (blob: Blob, opts: { encoding?: string }) => repoCall('upload', { size: blob.size, type: opts?.encoding ?? blob.type }),
  resolveHandle: async () => { throw new Error('fixture: no handle resolution'); },
  getProfile: async () => ({ data: { displayName: 'たびびと', handle: 'tutorial.invalid' } }),
  app: { bsky: { notification: { getUnreadCount: async () => ({ data: { count: 0 } }) } } },
  com: { atproto: {
    repo: {
      getRecord: (p: unknown) => repoCall('get', p),
      putRecord: (p: unknown) => repoCall('put', p),
      listRecords: (p: unknown) => repoCall('list', p),
      createRecord: (p: unknown) => repoCall('put', p),
      deleteRecord: (p: unknown) => repoCall('delete', p),
    },
    server: { getServiceAuth: async () => ({ data: { token: 'isolated-fixture-token' } }) },
  } },
} as unknown as Agent;
serveAdminPdsFrom('/fixture-pds');
createRoot(document.getElementById('root')!).render(
  <MemoryRouter initialEntries={[new URLSearchParams(location.search).get('path') ?? '/world']}>
    <SessionContext.Provider value={{ status: 'signed-in', did: agent.assertDid, agent }}>
      <Routes>
        <Route path="/" element={<AppShell />}>
          <Route path="world" element={<World />} />
          <Route path="debug/bookmark" element={<DebugBookmark />} />
          <Route path="settings" element={<Settings />} />
          <Route path="board" element={<p>クエスト掲示板 (fixture)</p>} />
          <Route path="me" element={<p>気質診断 (fixture)</p>} />
        </Route>
      </Routes>
    </SessionContext.Provider>
  </MemoryRouter>,
);
