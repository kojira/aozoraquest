import { mkdirSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { XP_EPOCH, type GameState } from '../../edge/src/game-state';
import { TEST_MONSTERS } from '../../../packages/core/src/__tests__/helpers/monster-fixture';
import { setInteriors, setMonsterOverrides, setNpcs, setGameQuests, setScenario, worldOverlay } from '@aozoraquest/core';
import { fixtureCacheDir, fixturePort, warmFixturePage } from './fixture-vite';

const PORT = fixturePort(4298);

// フィールドの HUD に 仲間の HP/MP を数字だけで出す (D-HUD-PARTY-001)。390px で 4 人でも 右上の現在地に重ならない。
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
  await warmFixturePage(browser, `http://127.0.0.1:${PORT}/e2e/fixtures/world-shell.html`);
});
test.afterAll(async () => { await vite?.close(); });
test.use({ viewport: { width: 390, height: 844 } });
const OUT = process.env.HUD_PARTY_OUT ?? 'test-results/world-hud-party';

const member = (id: string, name: string, archetype: string) => ({ id, name, archetype, star: 2, minLevel: 1, line: 'よろしく。', xp: 0 });
const cases = [
  { name: 'walking', party: { ids: ['g:1', 'g:2'], members: [member('g:1', 'ナツメ', 'miko'), member('g:2', 'カイト', 'warrior')], mp: { 'g:1': 4 } } },
  { name: 'low-hp', party: { ids: ['g:1', 'g:2', 'g:3'], members: [member('g:1', 'ナツメ', 'miko'), member('g:2', 'カイト', 'warrior'), member('g:3', 'ソラ', 'sage')], hp: { 'g:2': 2, 'g:3': 7 } } },
  { name: 'downed', party: { ids: ['g:1', 'g:2', 'g:3'], members: [member('g:1', 'ナツメ', 'miko'), member('g:2', 'カイト', 'warrior'), member('g:3', 'ソラ', 'sage')], hp: { 'g:3': 0 } } },
];

for (const c of cases) test(`フィールドの HUD に仲間の数字: ${c.name}`, async ({ page }) => {
  test.setTimeout(45_000);
  const town = worldOverlay().towns[0]!;
  const start = { x: town.x, y: town.y + 8 };
  setInteriors([], []); setNpcs([]); setGameQuests([]); setScenario([]); setMonsterOverrides(TEST_MONSTERS);
  const state = { did: 'did:plc:tutorial', power: 12, playerXp: 0, jobXp: {}, materials: {}, gear: [], ...start, xpEpoch: XP_EPOCH, version: 1, updatedAt: '', party: c.party } as unknown as GameState;
  const diag = { archetype: 'sage', rpgStats: { atk: 20, def: 15, agi: 15, int: 40, luk: 15 } };
  const records: Record<string, unknown> = {
    'app.aozoraquest.dev.world.monsters': { monsters: TEST_MONSTERS }, 'app.aozoraquest.test.analysis': diag,
    'app.aozoraquest.test.world': { ...start, gotStarterFeather: true, regions: [town.region], visitedTowns: [], hp: null, mp: null },
  };
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (!['127.0.0.1', 'localhost'].includes(url.hostname)) { await route.abort(); return; }
    if (url.pathname === '/fixture-pds') {
      const { op, params } = route.request().postDataJSON();
      const value = op === 'get' ? records[params.collection] : undefined;
      if (op === 'get') await route.fulfill({ status: value ? 200 : 404, json: value ? { value, cid: 'fixture' } : { error: 'RecordNotFound' } });
      else await route.fulfill({ json: op === 'put' ? { uri: 'at://fixture/record' } : { records: [] } });
      return;
    }
    if (url.pathname.endsWith('/me/state')) { await route.fulfill({ json: { state, initialized: false } }); return; }
    await route.continue();
  });
  await page.addInitScript(() => localStorage.setItem('aq-world-onboarding-done', '1'));
  await page.goto(`http://127.0.0.1:${PORT}/e2e/fixtures/world-shell.html`);
  await expect(page.getByLabel('ワールドマップ', { exact: true })).toBeVisible();
  const rows = page.locator('[data-hud-ally]');
  await expect(rows).toHaveCount(c.party.ids.length);
  await expect(page.locator('[data-hud-allies] [data-hud-bar]')).toHaveCount(0);
  await expect(rows.first()).toContainText(/ナツメ\s*HP \d+\/\d+\s*MP \d+\/\d+/);
  if (c.name === 'low-hp') await expect(page.locator('[data-hud-ally="g:2"] span', { hasText: /^HP 2\// })).toHaveCSS('color', 'rgb(232, 86, 106)');
  if (c.name === 'downed') await expect(page.locator('[data-hud-ally="g:3"] [data-hud-ally-down]')).toHaveText('たおれている');
  // 右上の現在地 (賢者には見える) とも、地図の外 (390px) とも重ならない。
  const allies = (await page.locator('[data-hud-allies]').boundingBox())!;
  const loc = await page.locator('[data-hud-location]').boundingBox();
  if (loc) expect(allies.x + allies.width <= loc.x || allies.y >= loc.y + loc.height).toBe(true);
  expect(allies.x + allies.width).toBeLessThanOrEqual(390);
  mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: path.join(OUT, `hud-party-${c.name}-390.png`) });
});
