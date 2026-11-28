import { test, expect, type Page } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { worldOverlay, setInteriors, setNpcs, setGameQuests, setScenario } from '@aozoraquest/core';

// D-DIAG-GATE-001 (#1073): いまの名前空間に気質診断が無い人は、世界を始めずに診断へ案内する。
// どの操作で edge が diagnosis_required / invalid_archetype を返しても同じ案内にする。
let vite: ViteDevServer;
test.beforeAll(async () => {
  vite = await createServer({ configFile: false, root: process.cwd(), plugins: [react()],
    resolve: { alias: { '@': path.join(process.cwd(), 'src') } },
    define: {
      'import.meta.env.VITE_NSID_ENV': JSON.stringify('test'), 'import.meta.env.VITE_NSID_ROOT': JSON.stringify('app.aozoraquest'),
      'import.meta.env.VITE_ADMIN_DIDS': JSON.stringify('did:plc:tutorialadmin'), 'import.meta.env.VITE_EDGE_URL': JSON.stringify('/fixture-api'),
      'import.meta.env.VITE_EDGE_DID': JSON.stringify('did:web:fixture.invalid'),
    }, server: { host: '127.0.0.1', port: 4197, strictPort: true } });
  await vite.listen();
});
test.afterAll(async () => { await vite?.close(); });
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const DIAG = { archetype: 'warrior', rpgStats: { atk: 40, def: 15, agi: 15, int: 15, luk: 15 } };

async function openWorld(page: Page, analysis: unknown, onMove: () => { status: number; json: unknown }) {
  const town = worldOverlay().towns[0]!;
  const start = { x: town.x, y: town.y + 8 };
  setInteriors([], []); setNpcs([]); setGameQuests([]); setScenario([]);
  const state = { did: 'did:plc:tutorial', power: 5, playerXp: 0, jobXp: {}, materials: {}, gear: [], ...start, xpEpoch: 1, version: 1, updatedAt: '' };
  const records: Record<string, unknown> = {
    ...(analysis ? { 'app.aozoraquest.test.analysis': analysis } : {}),
    'app.aozoraquest.test.world': { ...start, gotStarterFeather: true, regions: [town.region], visitedTowns: [], hp: null, mp: null },
  };
  const edgeCalls: string[] = [];
  const pdsWrites: string[] = [];
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (!['127.0.0.1', 'localhost'].includes(url.hostname)) { await route.abort(); return; }
    if (url.pathname === '/fixture-pds') {
      const { op, params } = route.request().postDataJSON();
      if (op === 'put') pdsWrites.push(params.collection);
      const value = op === 'get' ? records[params.collection] : undefined;
      if (op === 'get') await route.fulfill({ status: value ? 200 : 404, json: value ? { value, cid: 'fixture' } : { error: 'RecordNotFound' } });
      else await route.fulfill({ json: op === 'put' ? { uri: 'at://fixture/record' } : { records: [] } });
      return;
    }
    if (!url.pathname.startsWith('/fixture-api/')) { await route.continue(); return; }
    edgeCalls.push(url.pathname);
    if (url.pathname.endsWith('/me/state')) { await route.fulfill({ json: { state, initialized: false } }); return; }
    if (url.pathname.endsWith('/move')) { await route.fulfill(onMove()); return; }
    await route.fulfill({ status: 404, json: { error: 'not_found' } });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('aq-world-onboarding-done', '1'));
  await page.goto('http://127.0.0.1:4197/e2e/fixtures/world-shell.html');
  return { edgeCalls, pdsWrites, start };
}

async function expectGuidance(page: Page) {
  await expect(page.getByText('世界を歩くには、先に気質診断が必要だ。')).toBeVisible();
  await expect(page.getByRole('link', { name: '気質を調べる' })).toHaveAttribute('href', '/me');
  await expect(page.getByLabel('ワールドマップ', { exact: true })).toHaveCount(0);
}

// 世界の読み込みは診断が無いと現在地 (state) を読む前に止まる。/me/state は職の Lv 表示 (useJobXp、/me と共通) の読み取りだけ。
const walkCalls = (calls: string[]) => calls.filter((c) => !c.endsWith('/me/state') && !c.endsWith('/world/admin-cache'));

test('診断が無い人は世界を始めず、気質を調べる画面へ案内する (歩かない・世界の記録を書かない)', async ({ page }) => {
  test.setTimeout(60_000);
  page.setDefaultTimeout(10_000);
  const { edgeCalls, pdsWrites } = await openWorld(page, null, () => ({ status: 500, json: { error: 'unexpected' } }));
  await expectGuidance(page);
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(300);
  expect(walkCalls(edgeCalls)).toEqual([]);
  expect(pdsWrites).toEqual([]);
  await page.screenshot({ path: process.env.DIAG_GATE_SHOT ?? 'test-results/world-diagnosis-gate.png' });
});

test('職が不正な診断も同じ案内にする', async ({ page }) => {
  test.setTimeout(60_000);
  page.setDefaultTimeout(10_000);
  const { edgeCalls, pdsWrites } = await openWorld(page, { archetype: 'not-a-job', rpgStats: DIAG.rpgStats }, () => ({ status: 500, json: { error: 'unexpected' } }));
  await expectGuidance(page);
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(300);
  expect(walkCalls(edgeCalls)).toEqual([]);
  expect(pdsWrites).toEqual([]);
});

test('操作で edge が diagnosis_required を返したら、同じ案内に切り替える', async ({ page }) => {
  test.setTimeout(60_000);
  page.setDefaultTimeout(10_000);
  await openWorld(page, DIAG, () => ({ status: 409, json: { error: 'diagnosis_required', message: '診断が未実施 (先に気質診断が必要)' } }));
  await expect(page.getByLabel('ワールドマップ', { exact: true })).toBeVisible();
  await page.keyboard.press('ArrowUp');
  await expectGuidance(page);
});

test('診断ずみの人はふつうに世界に入って歩ける', async ({ page }) => {
  test.setTimeout(60_000);
  page.setDefaultTimeout(10_000);
  let moves = 0;
  const { edgeCalls, start } = await openWorld(page, DIAG, () => { moves++; return { status: 200, json: { x: start.x, y: start.y - moves, terrain: 'grass', token: `t${moves}` } }; });
  await expect(page.getByLabel('ワールドマップ', { exact: true })).toBeVisible();
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => moves).toBe(1);
  await expect(page.getByText('世界を歩くには、先に気質診断が必要だ。')).toHaveCount(0);
  expect(edgeCalls).toContain('/fixture-api/api/me/state');
});
