import { readFileSync, mkdirSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { tutorialEnv } from '../../edge/test/support/tutorial-env';
import { TEST_MONSTERS } from '../../../packages/core/src/__tests__/helpers/monster-fixture';
import {
  starterTownInterior, starterTownGates, starterTownShop, worldOverlay, townShopStock,
  setInteriors, setNpcs, setGameQuests, setScenario, setShopOverrides, encodeWorldMap, setMonsterOverrides, clearMonsters,
} from '@aozoraquest/core';
import { starterTownNpcs, starterTownQuests, starterTownScenario } from '../../../packages/core/src/__tests__/helpers/starter-town-fixture';
import { handleTurn, sealEncounter } from '../../edge/src/battle-resolver';
import { XP_EPOCH, type GameState } from '../../edge/src/game-state';
import { fixtureCacheDir, fixturePort, warmFixturePage } from './fixture-vite';

const PORT = fixturePort(4197);
const DIALOGUE_FIXTURE = JSON.parse(readFileSync(path.join(process.cwd(), '../../packages/core/src/__tests__/fixtures/dialogue.json'), 'utf8'));

// D-DIAG-GATE-001 (#1073): いまの名前空間に気質診断が無い人も、世界を歩いて戦える (見習い: とくぎ無し・弱い)。
// ギルドの受付 (Blueskyちゃん) が診断をすすめ、「しんだんを うける」で診断の画面 (/me) へ行ける。
const DID = 'did:plc:tutorial';
const NOW = 1_700_000_000;
const OUT = process.env.NOVICE_OUT ?? 'test-results/world-novice';
const NOVICE_LINE = 'ギルドで診断してもらうと、きみに合ったジョブが割り当てられて、ぐっと強くなるよ！';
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

/** edge を同じプロセスで動かす (診断・権威 state・ガードはこのストアから読む)。analysis が無ければ診断なし。 */
function edgeFetch(state: () => GameState, setState: (s: GameState) => void, analysis: unknown) {
  const guard: { v?: unknown; cid?: string } = {};
  let cid = 'gs0', n = 0;
  return (async (url: string, init: RequestInit = {}) => {
    if (url.includes('plc.directory')) return Response.json({ id: DID, service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://user-pds.fixture.invalid' }] });
    if (url.includes('getRecord')) {
      const col = new URL(url).searchParams.get('collection');
      if (col?.endsWith('.analysis')) return analysis ? Response.json({ cid: 'a', value: analysis }) : Response.json({ error: 'RecordNotFound' }, { status: 400 });
      if (col === 'app.aozoraquest.battleGuard') return guard.v ? Response.json({ cid: guard.cid, value: guard.v }) : Response.json({ error: 'RecordNotFound' }, { status: 400 });
      if (col === 'app.aozoraquest.gameState') return Response.json({ cid, value: state() });
      return Response.json({ error: 'RecordNotFound' }, { status: 400 });
    }
    const b = JSON.parse(init.body as string) as { collection: string; record?: unknown };
    if (url.includes('putRecord')) {
      if (b.collection === 'app.aozoraquest.battleGuard') { guard.v = b.record; guard.cid = `g${++n}`; return Response.json({ cid: guard.cid }); }
      setState(b.record as GameState); cid = `s${++n}`; return Response.json({ cid });
    }
    if (url.includes('deleteRecord')) { guard.v = undefined; return Response.json({}); }
    throw new Error(`External request forbidden: ${url}`);
  }) as typeof fetch;
}

async function readAll(page: Page) {
  for (let i = 0; i < 24 && await page.locator('.aq-dialogue-backdrop').count(); i++) {
    if (await page.getByRole('button').filter({ hasText: /しんだんを うける|話す/ }).count()) return;
    await page.locator('.aq-dialogue-pane').last().click();
  }
}

async function run(page: Page, mode: 'battle' | 'guild') {
  test.setTimeout(90_000);
  page.setDefaultTimeout(10_000);
  const town = worldOverlay().towns[0]!;
  const village = starterTownInterior(town);
  const gates = starterTownGates(town);
  const npcs = starterTownNpcs(), quests = starterTownQuests(), scenario = starterTownScenario();
  const shop = starterTownShop(town, townShopStock(town, 0));
  setMonsterOverrides(TEST_MONSTERS);
  setInteriors([village], gates); setNpcs(npcs); setGameQuests(quests); setScenario(scenario); setShopOverrides([shop]);
  const bluesky = npcs.find((n) => n.id === 'futaba-bluesky')!;
  // ギルドの扉の 2 マス下から始める (1 歩目は遭遇、2 歩目でギルド)。
  let state: GameState = { did: DID, activeQuests: [], power: 5, playerXp: 0, jobXp: {}, materials: {}, gear: [], x: bluesky.x, y: bluesky.y + (mode === 'guild' ? 1 : 2),
    mapId: village.id, xpEpoch: XP_EPOCH, version: 1, updatedAt: '' };
  const env = await tutorialEnv(NOW);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = edgeFetch(() => state, (s) => { state = s; }, undefined);
  const dialogue = { scenes: [...DIALOGUE_FIXTURE.scenes, { id: 'guild.novice', lines: [{ here: true, text: NOVICE_LINE }] }] };
  const records: Record<string, unknown> = {
    'app.aozoraquest.dev.world.monsters': { monsters: TEST_MONSTERS },
    'app.aozoraquest.dev.world.npcs': { npcs },
    'app.aozoraquest.dev.world.dialogue': dialogue,
    'app.aozoraquest.dev.world.interiors': { interiors: [{ ...village, tiles: undefined, gz: Buffer.from(await encodeWorldMap(village.tiles)).toString('base64') }], gates },
    'app.aozoraquest.dev.world.quests': { quests }, 'app.aozoraquest.dev.world.scenario': { events: scenario },
    'app.aozoraquest.dev.world.shops': { shops: [shop] },
    // app.aozoraquest.test.analysis は置かない = 診断なし
    'app.aozoraquest.test.world': { x: town.x, y: town.y, gotStarterFeather: true, regions: [town.region], visitedTowns: [], hp: null, mp: null },
  };
  const turns: Array<{ command: string; playerSkills: unknown }> = [];
  let moves = 0;
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') { await route.abort(); return; }
    if (url.pathname === '/fixture-pds') {
      const { op, params } = route.request().postDataJSON();
      const record = op === 'get' ? records[params.collection] : undefined;
      if (op === 'get') await route.fulfill({ status: record ? 200 : 404, json: record ? { value: record, cid: 'fixture-cid' } : { error: 'RecordNotFound' } });
      else await route.fulfill({ json: op === 'put' ? { uri: 'at://fixture/record' } : { records: [] } });
      return;
    }
    if (!url.pathname.startsWith('/fixture-api/')) { await route.continue(); return; }
    const body = route.request().postDataJSON();
    try {
      let result: unknown;
      if (url.pathname.endsWith('/me/state')) result = { state, initialized: false };
      else if (url.pathname.endsWith('/move')) {
        moves++;
        // 1 歩目: 本物の edge で見習いの遭遇を封印する (診断を読んで見習いに倒す)。
        if (mode === 'battle' && moves === 1) {
          state = { ...state, y: state.y - 1 };
          result = { mapId: village.id, x: state.x, y: state.y, terrain: 'grass', token: undefined, encounter: await sealEncounter(env, DID, state, state.x, state.y, 4242, NOW, 'app.aozoraquest.test', undefined, village.id) };
        } else { state = { ...state, x: state.x + body.dx, y: state.y + body.dy }; result = { mapId: village.id, x: state.x, y: state.y, terrain: 'grass' }; }
      } else if (url.pathname.endsWith('/battle/turn')) {
        const r = await handleTurn(env, DID, body.battleId, body.turn, body.command, NOW, 'app.aozoraquest.test', body.skillIndex ?? 0);
        turns.push({ command: body.command, playerSkills: r.state.playerSkills });
        result = r;
      } else if (url.pathname.endsWith('/gear')) result = { ok: true };
      else if (url.pathname.endsWith('/world/admin-cache')) { await route.fulfill({ status: 404, json: { error: 'not_found' } }); return; }
      else throw new Error(`Unexpected fixture API ${url.pathname}`);
      await route.fulfill({ json: result });
    } catch (error) {
      const e = error as Error & { status?: number; code?: string };
      await route.fulfill({ status: e.status ?? 500, json: { error: e.code, message: e.message } });
    }
  });
  mkdirSync(OUT, { recursive: true });
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() => { localStorage.setItem('aq-world-onboarding-done', '1'); localStorage.setItem('aq-world-menu-hint-done', '1'); });
    await page.goto(`http://127.0.0.1:${PORT}/e2e/fixtures/world-shell.html`);
    await expect(page.getByLabel('ワールドマップ', { exact: true })).toBeVisible();
    // HUD に見習いと出る。
    await expect(page.locator('[data-hud-job]')).toHaveText('見習い Lv1');
    await page.screenshot({ path: `${OUT}/hud.png` });

    if (mode === 'guild') {
      await page.keyboard.press('ArrowUp'); // 受付にぶつかる → あいさつ + 診断のすすめ
      let saw = false;
      for (let i = 0; i < 12 && !(await page.getByRole('button', { name: 'しんだんを うける' }).count()); i++) {
        await expect(page.locator('.aq-dialogue-pane').last()).toBeVisible();
        if ((await page.locator('.aq-dialogue-pane').last().innerText()).includes(NOVICE_LINE)) {
          saw = true;
          await page.screenshot({ path: `${OUT}/guild-line.png` });
        }
        await page.locator('.aq-dialogue-pane').last().click();
        await page.waitForTimeout(150);
      }
      expect(saw).toBe(true);
      const diagnose = page.getByRole('button', { name: 'しんだんを うける' });
      await expect(diagnose).toBeVisible();
      await page.screenshot({ path: `${OUT}/guild-choice.png` });
      await diagnose.click();
      await expect(page.getByText('気質診断 (fixture)')).toBeVisible();
      return;
    }
    // 1 歩目で見習いの遭遇が始まる (「気配」ではない)。
    await page.keyboard.press('ArrowUp');
    await expect.poll(() => moves).toBe(1);
    await expect(page.getByText('モンスターの気配がしたが、戦いを始められなかった。')).toHaveCount(0);
    await expect(page.locator('.dq-message')).toContainText('あらわれた', { timeout: 15_000 });
    const attack = page.getByRole('button', { name: 'たたかう' });
    for (let i = 0; i < 6 && !(await attack.count()); i++) { await page.locator('.dq-message').click(); await page.waitForTimeout(150); }
    await expect(attack).toBeVisible();
    await page.screenshot({ path: `${OUT}/battle.png` });
    await attack.click();
    await expect.poll(() => turns.length).toBeGreaterThan(0);
    expect(turns[0]).toEqual({ command: 'attack', playerSkills: [] }); // とくぎが無い

  } finally {
    globalThis.fetch = originalFetch;
    setScenario(null); setGameQuests(null); setNpcs(null); setInteriors(null, []); setShopOverrides(null); clearMonsters();
  }
}

test('診断の無い人は見習いで世界を歩き、とくぎ無しで戦える (「気配」にならない)', async ({ page }) => { await run(page, 'battle'); });
test('見習いはギルドで Blueskyちゃんに診断をすすめられ、「しんだんを うける」で診断の画面へ行ける', async ({ page }) => { await run(page, 'guild'); });
