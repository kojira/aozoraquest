import { test, expect } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { tutorialEnv } from '../../edge/test/support/tutorial-env';
import { TEST_MONSTERS } from '../../../packages/core/src/__tests__/helpers/monster-fixture';
import { clearMonsters, encodeWorldMap, ONSEN_PARTS, setInteriors, setMonsterOverrides, worldOverlay, type InteriorMap, type PartyRecruit } from '@aozoraquest/core';
import { handleMove } from '../../edge/src/battle-resolver';
import { handleInnRest } from '../../edge/src/inn-rest';
import { XP_EPOCH, type GameState } from '../../edge/src/game-state';
import { fixtureCacheDir, fixturePort, warmFixturePage } from './fixture-vite';

// 温泉 (D-ONSEN-001): 湯船のマスに立つ → 聞く → はい → 湯につかる場面 → タップで上がる → また歩ける。
const PORT = fixturePort(4302);
const URL_BASE = `http://127.0.0.1:${PORT}`;
const DIALOGUE_FIXTURE = JSON.parse(readFileSync(path.join(process.cwd(), '../../packages/core/src/__tests__/fixtures/dialogue.json'), 'utf8'));
const DID = 'did:plc:tutorial';
const NOW = 1_700_000_000;
const SHOTS = process.env.ONSEN_SHOTS ?? 'test-results';

let vite: ViteDevServer;
test.beforeAll(async ({ browser }) => {
  vite = await createServer({ cacheDir: fixtureCacheDir,
    configFile: false, root: process.cwd(), plugins: [react()],
    resolve: { alias: { '@': path.join(process.cwd(), 'src') } },
    define: {
      'import.meta.env.VITE_NSID_ENV': JSON.stringify('test'),
      'import.meta.env.VITE_NSID_ROOT': JSON.stringify('app.aozoraquest'),
      'import.meta.env.VITE_ADMIN_DIDS': JSON.stringify('did:plc:tutorialadmin'),
      'import.meta.env.VITE_EDGE_URL': JSON.stringify('/fixture-api'),
      'import.meta.env.VITE_EDGE_DID': JSON.stringify('did:web:fixture.invalid'),
    },
    server: { host: '127.0.0.1', port: PORT, strictPort: true },
  });
  await vite.listen();
  await warmFixturePage(browser, `${URL_BASE}/e2e/fixtures/tutorial.html`);
});
test.afterAll(async () => { await vite?.close(); });

/** 岩でかこんだ 4×3 の湯船と、手前の入口 (4, 6)。 */
function bathRoom(): InteriorMap {
  const size = 9, tiles = new Uint8Array(size * size);
  for (let y = 2; y <= 6; y++) for (let x = 2; x <= 7; x++) tiles[y * size + x] = x === 2 || x === 7 || y === 2 || y === 6 ? 2 : 1;
  tiles[6 * size + 4] = 1;
  return { id: 'bath', name: '岩の湯', size, tiles, parts: [{ terrain: 'floor-stone', name: '石畳', walkable: true }, ...ONSEN_PARTS], inn: { x: 4, y: 5, price: 0, kind: 'onsen' } };
}
const ally = (id: string, name: string, archetype: PartyRecruit['archetype']): PartyRecruit => ({ id, name, archetype, star: 2, minLevel: 1, line: 'よろしく。', xp: 0 });

test('湯船に立つと聞き、はい で全回復して湯につかり、上がるとまた歩ける', async ({ page }) => {
  test.setTimeout(60_000);
  page.setDefaultTimeout(8_000);
  const town = worldOverlay().towns[0]!;
  const room = bathRoom();
  setMonsterOverrides(TEST_MONSTERS);
  setInteriors([room], []);
  let state: GameState = { did: DID, activeQuests: [], power: 0, playerXp: 0, jobXp: {}, materials: {}, gear: [], x: 4, y: 7, mapId: room.id, carryHp: 3, carryMp: 1,
    party: { ids: ['g:a', 'g:b', 'g:c'], members: [ally('g:a', 'ミナト', 'miko'), ally('g:b', 'ソラ', 'mage'), ally('g:c', 'リク', 'guardian')], hp: { 'g:a': 4, 'g:c': 0 } },
    xpEpoch: XP_EPOCH, version: 1, updatedAt: '' };
  let cid = 'initial', rev = 0;
  const env = await tutorialEnv(NOW);
  const diag = { archetype: 'warrior', rpgStats: { atk: 40, def: 15, agi: 15, int: 15, luk: 15 } };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    if (url.includes('pds.fixture.invalid') && url.includes('getRecord')) return Response.json({ cid, value: state });
    if (url.includes('pds.fixture.invalid') && url.includes('putRecord')) {
      const b = JSON.parse(init.body as string);
      if (b.swapRecord && b.swapRecord !== cid) return Response.json({ error: 'InvalidSwap' }, { status: 400 });
      state = b.record; cid = `r${++rev}`;
      return Response.json({ cid });
    }
    if (url.includes('getRecord') && url.includes('analysis')) return Response.json({ value: diag });
    throw new Error(`External request forbidden in onsen test: ${new URL(url).hostname}`);
  }) as typeof fetch;
  const records: Record<string, unknown> = {
    'app.aozoraquest.dev.world.monsters': { monsters: TEST_MONSTERS },
    'app.aozoraquest.dev.world.dialogue': DIALOGUE_FIXTURE,
    'app.aozoraquest.dev.world.interiors': { interiors: [{ ...room, tiles: undefined, gz: Buffer.from(await encodeWorldMap(room.tiles)).toString('base64') }], gates: [] },
    'app.aozoraquest.test.analysis': diag,
    'app.aozoraquest.test.world': { x: town.x, y: town.y, gotStarterFeather: true, regions: [town.region], visitedTowns: [], hp: 3, mp: 1 },
  };
  let rests = 0, moves = 0;
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') { await route.abort(); return; }
    if (url.pathname === '/fixture-pds') {
      const { op, params } = route.request().postDataJSON();
      if (op === 'get') {
        const record = records[params.collection];
        await route.fulfill({ status: record ? 200 : 404, json: record ? { value: record, cid: 'fixture-cid' } : { error: 'RecordNotFound' } });
      } else if (op === 'put') { records[params.collection] = params.record; await route.fulfill({ json: { uri: 'at://fixture/record' } }); }
      else await route.fulfill({ json: { records: [] } });
      return;
    }
    if (!url.pathname.startsWith('/fixture-api/')) { await route.continue(); return; }
    const body = route.request().postDataJSON();
    try {
      let result: unknown;
      if (url.pathname.endsWith('/me/state')) result = { state, initialized: false };
      else if (url.pathname.endsWith('/move')) { moves++; result = await handleMove(env, DID, body.dx, body.dy, body.token, NOW); }
      else if (url.pathname.endsWith('/inn/rest')) { rests++; result = await handleInnRest(env, DID, body.token, NOW); }
      else if (url.pathname.endsWith('/gear')) result = {};
      else throw new Error(`Unexpected fixture API ${url.pathname}`);
      await route.fulfill({ json: result });
    } catch (error) {
      const e = error as Error & { status?: number; code?: string };
      await route.fulfill({ status: e.status ?? 500, json: { error: e.code, message: e.message } });
    }
  });
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${URL_BASE}/e2e/fixtures/tutorial.html`);
    await expect(page.getByLabel('ワールドマップ')).toBeVisible();
    const backdrop = page.locator('.aq-dialogue-backdrop');
    const pane = page.locator('.aq-dialogue-pane').last();
    await expect(backdrop).toBeVisible(); // 導入
    for (let i = 0; i < 40 && await backdrop.count(); i++) await pane.click();
    await expect(backdrop).toHaveCount(0);

    const step = async (key: string) => {
      const done = page.waitForResponse((r) => r.url().endsWith('/api/world/move'));
      await page.keyboard.press(key);
      await done;
    };
    await step('ArrowUp');
    await page.waitForTimeout(400);
    await step('ArrowUp');
    await expect(pane).toContainText('温泉だ。入っていく？');
    await expect(page.getByRole('button', { name: 'はい', exact: true })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/onsen-1-ask-390.png` });
    await page.getByRole('button', { name: 'はい', exact: true }).click();

    const scene = page.locator('[data-onsen-scene]');
    await expect(scene).toBeVisible();
    await expect(page.locator('[data-onsen-bather]')).toHaveCount(3); // 倒れた 1 人は湯船にいない
    expect([rests, state.carryHp, state.carryMp, state.party?.hp]).toEqual([1, undefined, undefined, { 'g:c': 0 }]);
    await expect(pane).toContainText('あたたまっていく。');
    await page.waitForTimeout(1500); // 湯気が晴れた絵を撮る
    await page.screenshot({ path: `${SHOTS}/onsen-2-bath-390.png` });
    // 場面のあいだは歩けない
    const before = moves;
    await page.keyboard.press('ArrowDown');
    for (let i = 0; i < 12 && await backdrop.count(); i++) await backdrop.click({ position: { x: 20, y: 800 } });
    await expect(scene).toHaveAttribute('data-onsen-scene', 'leaving');
    await page.keyboard.press('ArrowDown');
    await expect(scene).toHaveCount(0);
    expect(moves).toBe(before);
    await page.screenshot({ path: `${SHOTS}/onsen-3-after-390.png` });

    await step('ArrowDown');
    expect(moves).toBe(before + 1);
    expect(errors).toEqual([]);
  } finally {
    globalThis.fetch = originalFetch;
    setInteriors(null, []); clearMonsters();
  }
});
