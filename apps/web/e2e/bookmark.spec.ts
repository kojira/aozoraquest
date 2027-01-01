import { mkdirSync } from 'node:fs';
import { test, expect, type BrowserContext } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { XP_EPOCH } from '../../edge/src/game-state';
import { TEST_MONSTERS } from '../../../packages/core/src/__tests__/helpers/monster-fixture';
import { worldOverlay } from '@aozoraquest/core';
import { fixtureCacheDir, fixturePort, warmFixturePage } from './fixture-vite';

// 節目の画面 (D-BOOKMARK-001): 移る → 印が出る → 戻す。開いたままのワールドのタブは離れる。節目の中身は作り物。
const PORT = fixturePort(4341);
const SHELL = `http://127.0.0.1:${PORT}/e2e/fixtures/world-shell.html`;
const OUT = process.env.BOOKMARK_OUT ?? 'test-results/bookmark';
const WORLD = 'app.aozoraquest.test.world';
let vite: ViteDevServer;
test.beforeAll(async ({ browser }) => {
  vite = await createServer({ cacheDir: fixtureCacheDir, configFile: false, root: process.cwd(), plugins: [react()],
    resolve: { alias: { '@': path.join(process.cwd(), 'src') } },
    define: {
      'import.meta.env.VITE_NSID_ENV': JSON.stringify('test'),
      'import.meta.env.VITE_NSID_ROOT': JSON.stringify('app.aozoraquest'),
      'import.meta.env.VITE_ADMIN_DIDS': JSON.stringify('did:plc:tutorialadmin'),
      'import.meta.env.VITE_EDGE_URL': JSON.stringify('/fixture-api'),
      'import.meta.env.VITE_EDGE_DID': JSON.stringify('did:web:fixture.invalid'),
    }, server: { host: '127.0.0.1', port: PORT, strictPort: true } });
  await vite.listen();
  await warmFixturePage(browser, SHELL);
});
test.afterAll(async () => { await vite?.close(); });
test.use({ viewport: { width: 390, height: 844 } });

const towns = worldOverlay().towns;
const home = { x: towns[0]!.x, y: towns[0]!.y }, there = { x: towns[1]!.x, y: towns[1]!.y };
const bookmarks = [
  { id: 'test-a', name: 'はじめの町', description: '町に着いたところ', level: 3, gearGrade: 1 },
  { id: 'test-b', name: 'となりの町', description: '町に着いたところ', level: 11, gearGrade: 2 },
];

async function serve(context: BrowserContext) {
  const stateAt = (at: { x: number; y: number }) => ({ did: 'did:plc:tutorial', power: 12, playerXp: 0, jobXp: {}, materials: {}, gear: [], ...at, lastTown: at, questsDone: [], xpEpoch: XP_EPOCH, version: 1, updatedAt: '' });
  const fake = { active: null as { id: string; at: string } | null };
  const records: Record<string, Record<string, unknown>> = {
    'app.aozoraquest.dev.world.monsters/self': { monsters: TEST_MONSTERS },
    'app.aozoraquest.test.analysis/self': { archetype: 'sage', rpgStats: { atk: 20, def: 15, agi: 15, int: 40, luk: 15 } },
    [`${WORLD}/self`]: { ...home, gotStarterFeather: true, regions: [towns[0]!.region], visitedTowns: [] },
  };
  await context.addInitScript(() => localStorage.setItem('aq-world-onboarding-done', '1'));
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (!['127.0.0.1', 'localhost'].includes(url.hostname)) { await route.abort(); return; }
    if (url.pathname === '/fixture-pds') {
      const { op, params } = route.request().postDataJSON();
      const key = `${params.collection}/${params.rkey}`;
      if (op === 'put') records[key] = params.record;
      if (op === 'delete') delete records[key];
      if (op === 'get' && !records[key]) await route.fulfill({ status: 404, json: { error: 'RecordNotFound' } });
      else await route.fulfill({ json: op === 'get' ? { value: records[key], cid: 'fixture' } : op === 'list' ? { records: [] } : { uri: 'at://fixture/record' } });
      return;
    }
    if (url.pathname.endsWith('/me/state')) { await route.fulfill({ json: { state: stateAt(fake.active ? there : home), initialized: true } }); return; }
    const op = /\/api\/bookmark\/(\w+)$/.exec(url.pathname)?.[1];
    if (op) {
      if (op === 'apply') fake.active = { id: route.request().postDataJSON().id, at: 'now' };
      if (op === 'restore') fake.active = null;
      await route.fulfill({ json: op === 'list' ? { bookmarks } : { active: fake.active, hasBackup: fake.active !== null } });
      return;
    }
    await route.continue();
  });
  return { records };
}

test('節目に移って、元のデータに戻す', async ({ page, context }) => {
  test.setTimeout(60_000);
  mkdirSync(OUT, { recursive: true });
  const { records } = await serve(context);
  const before = structuredClone(records[`${WORLD}/self`]);
  const asked: string[] = [];
  page.on('dialog', (d) => { asked.push(d.message()); void d.accept(); });
  await page.goto(`${SHELL}?path=/debug/bookmark`);
  await expect(page.getByRole('button', { name: 'となりの町に移る' })).toBeVisible();
  await page.screenshot({ path: path.join(OUT, 'list-390.png') });

  await page.getByRole('button', { name: 'となりの町に移る' }).click();
  await expect(page.getByRole('status')).toContainText('「となりの町」に移りました');
  await expect(page.getByText('今は「となりの町」にいます。')).toBeVisible();
  expect(asked[0]).toContain('閉じてください');
  expect(records[`${WORLD}/self`]).toMatchObject({ lastTownX: there.x, lastTownY: there.y });
  await page.screenshot({ path: path.join(OUT, 'active-390.png') });

  await page.getByRole('button', { name: '元のデータに戻す' }).click();
  await expect(page.getByRole('status')).toContainText('元のデータに戻しました');
  await expect(page.getByRole('button', { name: '元のデータに戻す' })).toHaveCount(0);
  expect(records[`${WORLD}/self`]).toMatchObject(before!);
  await page.screenshot({ path: path.join(OUT, 'restored-390.png') });
});

test('ワールドを開いたままのほかのタブは、節目に移るとワールドを離れる', async ({ page, context }) => {
  test.setTimeout(60_000);
  await serve(context);
  const other = await context.newPage();
  await other.goto(SHELL);
  await expect(other.getByLabel('ワールドマップ', { exact: true })).toBeVisible();
  page.on('dialog', (d) => void d.accept());
  await page.goto(`${SHELL}?path=/debug/bookmark`);
  await page.getByRole('button', { name: 'はじめの町に移る' }).click();
  await expect.poll(() => new URL(other.url()).pathname).toBe('/');
  await expect(page.getByRole('status')).toContainText('移りました');
});
