import { mkdirSync, readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { tutorialEnv } from '../../edge/test/support/tutorial-env';
import { claimXp } from '../../edge/src/xp-claim';
import { XP_EPOCH, normalizeState, type GameState } from '../../edge/src/game-state';
import { worldOverlay, setInteriors, setNpcs, setGameQuests, setScenario } from '@aozoraquest/core';
import { fixtureCacheDir, fixturePort, warmFixturePage } from './fixture-vite';

// D-WORLD-POST-001: ことだまの羽ペン。どうぐ → かく で投稿の窓が開き、とどけると
// 投稿 (createRecord / uploadBlob) → すぐ申告 (/api/xp/claim は本物の edge の claimXp) → HUD の P が +1 → 1 行。
const PORT = fixturePort(4393);
const DID = 'did:plc:tutorial';
const NOW = Math.floor(Date.now() / 1000);
const OUT = process.env.WORLD_POST_OUT ?? 'test-results/world-post-pen';
const POSTED_LINE = '（ことばが そらへ とどいた。胸の奥に、ことばの ちからが すこし もどった）';
const DIALOGUE_FIXTURE = JSON.parse(readFileSync(path.join(process.cwd(), '../../packages/core/src/__tests__/fixtures/dialogue.json'), 'utf8'));

let vite: ViteDevServer;
test.beforeAll(async ({ browser }) => {
  vite = await createServer({ cacheDir: fixtureCacheDir, configFile: false, root: process.cwd(), plugins: [react()],
    resolve: { alias: { '@': path.join(process.cwd(), 'src') } },
    define: {
      'import.meta.env.VITE_NSID_ENV': JSON.stringify('test'), 'import.meta.env.VITE_NSID_ROOT': JSON.stringify('app.aozoraquest'),
      'import.meta.env.VITE_ADMIN_DIDS': JSON.stringify('did:plc:tutorialadmin'), 'import.meta.env.VITE_EDGE_URL': JSON.stringify('/fixture-api'),
      'import.meta.env.VITE_EDGE_DID': JSON.stringify('did:web:fixture.invalid'),
    }, server: { host: '127.0.0.1', port: PORT, strictPort: true } });
  await vite.listen();
  await warmFixturePage(browser, `http://127.0.0.1:${PORT}/e2e/fixtures/world-shell.html`);
});
test.afterAll(async () => { await vite?.close(); });
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

interface Harness { posts: Array<{ rkey: string; record: Record<string, unknown> }>; blobs: number[]; claims: Array<{ archetype: string; postUri: string }> }

async function setup(page: Page, opts: { novice: boolean }): Promise<Harness & { state: () => GameState }> {
  const town = worldOverlay().towns[0]!;
  setInteriors([], []); setNpcs([]); setGameQuests([]); setScenario([]);
  let state: GameState = normalizeState({ did: DID, activeQuests: [], power: 4, playerXp: 0, jobXp: {}, materials: { herb: 1 }, gear: [],
    x: town.x, y: town.y + 2, xpEpoch: XP_EPOCH, version: 1, updatedAt: '' });
  let cid = 'gs0', n = 0;
  const h: Harness = { posts: [], blobs: [], claims: [] };
  const env = await tutorialEnv(NOW);
  const diag = opts.novice ? undefined : { archetype: 'warrior', rpgStats: { atk: 40, def: 15, agi: 15, int: 15, luk: 15 }, cognitiveScores: {} };
  // 本物の edge (claimXp) が読む先: PLC → ユーザーの PDS の getRecord (作った投稿) / 権威 state の get/put。
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    if (url.includes('plc.directory')) return Response.json({ id: DID, service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://user-pds.fixture.invalid' }] });
    if (url.includes('getRecord')) {
      const u = new URL(url);
      if (u.searchParams.get('collection') === 'app.bsky.feed.post') {
        const p = h.posts.find((x) => x.rkey === u.searchParams.get('rkey'));
        return p ? Response.json({ uri: 'x', cid: 'p', value: p.record }) : Response.json({ error: 'RecordNotFound' }, { status: 400 });
      }
      // 積む職はサーバーが本人の診断から決める (client の archetype は使わない)。
      if (u.searchParams.get('collection')?.endsWith('.analysis')) return diag ? Response.json({ uri: 'a', cid: 'a', value: diag }) : Response.json({ error: 'RecordNotFound' }, { status: 400 });
      return Response.json({ cid, value: state });
    }
    if (url.includes('putRecord')) {
      const b = JSON.parse(init.body as string) as { record: GameState };
      state = b.record; cid = `s${++n}`; return Response.json({ cid });
    }
    throw new Error(`External request forbidden: ${url}`);
  }) as typeof fetch;
  page.on('close', () => { globalThis.fetch = originalFetch; });

  const records: Record<string, unknown> = {
    'app.aozoraquest.dev.world.dialogue': { scenes: [...DIALOGUE_FIXTURE.scenes, { id: 'power.posted', lines: [{ text: POSTED_LINE }] }] },
    'app.aozoraquest.dev.world.npcs': { npcs: [] }, 'app.aozoraquest.dev.world.quests': { quests: [] }, 'app.aozoraquest.dev.world.scenario': { events: [] },
    ...(diag ? { 'app.aozoraquest.test.analysis': diag } : {}),
    'app.aozoraquest.test.world': { x: town.x, y: town.y + 2, gotStarterFeather: true, regions: [town.region], visitedTowns: [], hp: null, mp: null },
  };
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') { await route.abort(); return; }
    if (url.pathname === '/fixture-pds') {
      const { op, params } = route.request().postDataJSON();
      if (op === 'get') {
        const record = records[params.collection];
        await route.fulfill({ status: record ? 200 : 404, json: record ? { value: record, cid: 'fixture-cid' } : { error: 'RecordNotFound' } });
      } else if (op === 'put' && params.collection === 'app.bsky.feed.post') {
        // createRecord (agent.post)。rkey はクライアントが付ける (無ければここで振る)。
        const rkey = params.rkey ?? `p${h.posts.length + 1}`;
        h.posts.push({ rkey, record: params.record });
        await route.fulfill({ json: { uri: `at://${DID}/app.bsky.feed.post/${rkey}`, cid: `pc${h.posts.length}` } });
      } else if (op === 'put') { records[params.collection] = params.record; await route.fulfill({ json: { uri: 'at://fixture/record', cid: 'c' } }); }
      else if (op === 'upload') {
        h.blobs.push(params.size);
        await route.fulfill({ json: { blob: { $type: 'blob', ref: { $link: 'bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku' }, mimeType: params.type, size: params.size } } });
      } else await route.fulfill({ json: { records: [] } });
      return;
    }
    if (!url.pathname.startsWith('/fixture-api/')) { await route.continue(); return; }
    try {
      if (url.pathname.endsWith('/me/state')) { await route.fulfill({ json: { state, initialized: true } }); return; }
      if (url.pathname.endsWith('/xp/claim')) {
        const body = route.request().postDataJSON() as { archetype?: string; postUri: string };
        h.claims.push(body);
        await route.fulfill({ json: await claimXp(env, DID, body, NOW) });
        return;
      }
      if (url.pathname.endsWith('/world/admin-cache')) { await route.fulfill({ status: 404, json: { error: 'not_found' } }); return; }
      await route.fulfill({ json: { ok: true } });
    } catch (error) {
      const e = error as Error & { status?: number; code?: string };
      await route.fulfill({ status: e.status ?? 500, json: { error: e.code, message: e.message } });
    }
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => { localStorage.setItem('aq-world-onboarding-done', '1'); localStorage.setItem('aq-world-menu-hint-done', '1'); });
  await page.goto(`http://127.0.0.1:${PORT}/e2e/fixtures/world-shell.html`);
  await expect(page.getByLabel('ワールドマップ', { exact: true })).toBeVisible();
  return { ...h, get posts() { return h.posts; }, state: () => state };
}

async function openPen(page: Page) {
  const map = (await page.getByLabel('ワールドマップ', { exact: true }).boundingBox())!;
  await page.mouse.click(map.x + map.width / 2, map.y + map.height / 2);
  await page.getByRole('dialog', { name: 'コマンド' }).getByRole('button', { name: 'どうぐ', exact: true }).click();
  const items = page.getByRole('dialog', { name: 'どうぐ' });
  await expect(items).toContainText('だいじなもの');
  await expect(items).toContainText('ことだまの羽ペン');
  return items;
}

const hudPower = (page: Page) => page.locator('[data-hud-power]');

test('どうぐ → かく で窓が開き、けしきと #あおぞらワールド を付けて とどけると、すぐ P が +1 され 1 行が出る。15 秒は書けない', async ({ page }) => {
  test.setTimeout(90_000);
  mkdirSync(OUT, { recursive: true });
  const h = await setup(page, { novice: false });
  await expect(hudPower(page)).toContainText('4');
  const items = await openPen(page);
  await page.screenshot({ path: `${OUT}/items-390.png` });
  await items.getByRole('button', { name: 'かく' }).click();
  const sheet = page.getByRole('dialog', { name: 'ことだまの羽ペン' });
  await expect(sheet).toBeVisible();
  const text = sheet.getByLabel('とどける ことば');
  await expect(text).toHaveValue(/#あおぞらワールド$/);
  await expect(sheet.locator('[data-world-post-preview]')).toBeVisible({ timeout: 15_000 });
  await expect(sheet.getByLabel('けしきの説明')).toHaveValue(/^あおぞらワールドの .+ にて$/);
  await page.screenshot({ path: `${OUT}/compose-390.png` });
  // タグのチェック: 外すと本文から消え、付けると戻る
  const tag = sheet.getByRole('checkbox', { name: '#あおぞらワールド をつける' });
  await expect(tag).toBeChecked();
  await tag.uncheck();
  await expect(text).not.toHaveValue(/#あおぞらワールド/);
  await tag.check();
  await expect(text).toHaveValue(/#あおぞらワールド$/);
  await text.fill('たびの とちゅうで ひとやすみ。\n#あおぞらワールド');
  await sheet.getByRole('button', { name: 'とどける' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('.aq-dialogue-pane').last()).toContainText('ことばが そらへ とどいた');
  await expect(hudPower(page)).toContainText('5');
  await page.screenshot({ path: `${OUT}/done-390.png` });
  expect(h.blobs).toHaveLength(1);
  expect(h.posts).toHaveLength(1);
  const rec = h.posts[0]!.record as { text: string; embed?: { images: Array<{ alt: string }> } };
  expect(rec.text).toContain('#あおぞらワールド');
  expect(rec.embed?.images[0]?.alt).toMatch(/^あおぞらワールドの .+ にて$/);
  expect(h.claims.map((c) => c.postUri)).toEqual([`at://${DID}/app.bsky.feed.post/${h.posts[0]!.rkey}`]);
  expect(Object.keys(h.state().jobXp)).toEqual(['warrior']); // サーバーが診断から決めた職
  expect(h.state().power).toBe(5);
  // 読み終えて、すぐもう一度: 15 秒たっていないので書けない (物語の 1 行)
  await page.locator('.aq-dialogue-pane').last().click();
  await expect(page.locator('.aq-dialogue-pane')).toHaveCount(0);
  const again = await openPen(page);
  await again.getByRole('button', { name: 'かく' }).click();
  await expect(again).toContainText('インクが、まだかわいていない');
  await expect(page.getByRole('dialog', { name: 'ことだまの羽ペン' })).toHaveCount(0);
  await page.screenshot({ path: `${OUT}/cooldown-390.png` });
});

test('けしきのチェックを外すと画像なしで投稿され、見習いでも P が +1 される', async ({ page }) => {
  test.setTimeout(90_000);
  const h = await setup(page, { novice: true });
  await expect(hudPower(page)).toContainText('4');
  const items = await openPen(page);
  await items.getByRole('button', { name: 'かく' }).click();
  const sheet = page.getByRole('dialog', { name: 'ことだまの羽ペン' });
  await expect(sheet.locator('[data-world-post-preview]')).toBeVisible({ timeout: 15_000 });
  await sheet.getByRole('checkbox', { name: 'いまの けしきを そえる' }).uncheck();
  await expect(sheet.locator('[data-world-post-preview]')).toHaveCount(0);
  await sheet.getByRole('button', { name: 'とどける' }).click();
  await expect(hudPower(page)).toContainText('5');
  expect(h.blobs).toHaveLength(0);
  expect((h.posts[0]!.record as { embed?: unknown }).embed).toBeUndefined();
  expect(h.claims).toHaveLength(1);
  expect(Object.keys(h.state().jobXp)).toEqual(['novice']); // 診断なし → サーバーが見習いに積む
});
