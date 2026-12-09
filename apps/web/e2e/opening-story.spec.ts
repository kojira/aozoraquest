import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { tutorialEnv } from '../../edge/test/support/tutorial-env';
import { TEST_MONSTERS } from '../../../packages/core/src/__tests__/helpers/monster-fixture';
import {
  starterTownInterior, starterTownGates, starterTownShop,
  worldOverlay, townShopStock, setInteriors, setNpcs, setGameQuests, setScenario, setShopOverrides, encodeWorldMap, setMonsterOverrides, clearMonsters,
} from '@aozoraquest/core';
import { starterTownNpcs, starterTownQuests, starterTownScenario } from '../../../packages/core/src/__tests__/helpers/starter-town-fixture';
import { handleQuestAccept, handleQuestComplete } from '../../edge/src/game-quest';
import { cidFor } from '../../../packages/core/src/__tests__/helpers/npc-images';
import { applyBattleOutcome } from '../../edge/src/battle-reward';
import { handleMove } from '../../edge/src/battle-resolver';
import { XP_EPOCH, type GameState } from '../../edge/src/game-state';
import { fixtureCacheDir, fixturePort, warmFixturePage } from './fixture-vite';

const PORT = fixturePort(4177);
const DIALOGUE_FIXTURE = JSON.parse(readFileSync(path.join(process.cwd(), '../../packages/core/src/__tests__/fixtures/dialogue.json'), 'utf8'));

const DID = 'did:plc:tutorial';
const ADMIN = 'did:plc:tutorialadmin';
const NOW = 1_700_000_000;
let vite: ViteDevServer;
test.beforeAll(async ({ browser }) => {
  vite = await createServer({ cacheDir: fixtureCacheDir,
    configFile: false, root: process.cwd(), plugins: [react()],
    resolve: { alias: { '@': path.join(process.cwd(), 'src') } },
    define: {
      'import.meta.env.VITE_NSID_ENV': JSON.stringify('test'),
      'import.meta.env.VITE_NSID_ROOT': JSON.stringify('app.aozoraquest'),
      'import.meta.env.VITE_ADMIN_DIDS': JSON.stringify(ADMIN),
      'import.meta.env.VITE_EDGE_URL': JSON.stringify('/fixture-api'),
      'import.meta.env.VITE_EDGE_DID': JSON.stringify('did:web:fixture.invalid'),
    },
    server: { host: '127.0.0.1', port: PORT, strictPort: true },
  });
  await vite.listen();
  await warmFixturePage(browser, `http://127.0.0.1:${PORT}/e2e/fixtures/tutorial.html`);
});
test.afterAll(async () => { await vite?.close(); });

async function readAll(page: Page) {
  for (let i = 0; i < 16 && await page.locator('.aq-dialogue-backdrop').count(); i++) {
    if (await page.locator('.aq-dialogue-pane button').count()) return;
    // 会話イラストつきの窓 (#696) は画面中央を覆うので、送りは画面上端をタップする。
    await page.locator('.aq-dialogue-backdrop').click({ position: { x: 195, y: 8 } });
  }
}

const SHOTS = process.env.OPENING_SHOTS ?? 'test-results/opening-story';

const dialogueGeometry = new Map<number, { frame: { x: number; y: number; width: number; height: number }; portrait?: { x: number; y: number; width: number; height: number }; plate?: { x: number; y: number; height: number } }>();
async function captureMapDialogue(page: Page, stage: string) {
  mkdirSync(SHOTS, { recursive: true });
  for (const viewport of [{ width: 320, height: 640 }, { width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    const map = (await page.getByLabel('ワールドマップ').boundingBox())!;
    const pane = page.locator('.aq-dialogue-pane').last();
    await pane.evaluate(el => { el.scrollTop = 0; });
    const frame = (await pane.boundingBox())!;
    const image = page.locator('img[alt$="の会話イラスト"]');
    const portrait = await image.count() ? (await image.boundingBox())! : undefined;
    const plate = await page.locator('.aq-dialogue-pane').count() > 1 ? (await page.locator('.aq-dialogue-pane').first().boundingBox())! : undefined;
    const prefix = `${SHOTS}/${stage}-${viewport.width}`;
    writeFileSync(`${prefix}.json`, JSON.stringify({ viewport, map, frame, portrait, plate }, null, 2));
    await page.screenshot({ path: `${prefix}.png` });
    expect.soft(Math.abs(frame.width - map.width * .96), `${stage}: width=96%`).toBeLessThan(1);
    expect.soft(Math.abs(frame.height - map.height * .35), `${stage}: height=35%`).toBeLessThan(1);
    expect.soft(Math.abs(frame.x - (map.x + map.width * .02)), `${stage}: centered`).toBeLessThan(1);
    const previous = dialogueGeometry.get(viewport.width);
    if (previous) {
      expect.soft(frame, `${stage}: fixed frame`).toEqual(previous.frame);
      if (portrait && previous.portrait) expect.soft(portrait, `${stage}: fixed portrait`).toEqual(previous.portrait);
      if (plate && previous.plate) expect.soft({ x: plate.x, y: plate.y, height: plate.height }, `${stage}: fixed nameplate`).toEqual({ x: previous.plate.x, y: previous.plate.y, height: previous.plate.height });
    } else dialogueGeometry.set(viewport.width, { frame, portrait, plate });
    for (const box of [frame, portrait, plate].filter(Boolean) as typeof frame[]) {
      expect(box.x).toBeGreaterThanOrEqual(map.x);
      expect(box.y).toBeGreaterThanOrEqual(map.y);
      expect(box.x + box.width).toBeLessThanOrEqual(map.x + map.width + 1);
      expect(box.y + box.height).toBeLessThanOrEqual(map.y + map.height + 1);
    }
    expect(await pane.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    if (portrait) {
      expect(await image.evaluate(el => getComputedStyle(el).objectFit)).toBe('contain');
      expect(await image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(512);
      expect(portrait.height).toBeGreaterThan(80);
    }
    for (const button of await pane.getByRole('button').all()) {
      await button.scrollIntoViewIfNeeded();
      const box = (await button.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(frame.y);
      expect(box.y + box.height).toBeLessThanOrEqual(frame.y + frame.height + 1);
    }
    await pane.evaluate(el => { el.scrollTop = 0; });
  }
}

async function captureQuestChoices(page: Page, stage: string) {
  mkdirSync(SHOTS, { recursive: true });
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const map = (await page.getByLabel('ワールドマップ').boundingBox())!;
    const pane = page.locator('.aq-dialogue-pane').last();
    const box = (await pane.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(map.x);
    expect(box.y).toBeGreaterThanOrEqual(map.y);
    expect(box.x + box.width).toBeLessThanOrEqual(map.x + map.width + 1);
    expect(box.y + box.height).toBeLessThanOrEqual(map.y + map.height + 1);
    expect(await pane.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    for (const button of await pane.getByRole('button').all()) {
      await button.scrollIntoViewIfNeeded();
      const b = (await button.boundingBox())!;
      expect(b.x).toBeGreaterThanOrEqual(box.x);
      expect(b.y).toBeGreaterThanOrEqual(box.y);
      expect(b.x + b.width).toBeLessThanOrEqual(box.x + box.width + 1);
      expect(b.y + b.height).toBeLessThanOrEqual(box.y + box.height + 1);
    }
    await pane.evaluate(el => { el.scrollTop = 0; });
    await page.screenshot({ path: `${SHOTS}/${stage}-${width}.png` });
  }
}

async function captureQuestLog(page: Page, stage: string) {
  mkdirSync(SHOTS, { recursive: true });
  const menu = page.getByRole('dialog', { name: 'コマンド' });
  await page.screenshot({ path: `${SHOTS}/${stage}-menu-390.png` });
  await menu.getByRole('button', { name: 'クエスト', exact: true }).click();
  await expect(menu).toHaveCount(0);
  const log = page.getByRole('dialog', { name: 'クエスト' });
  await expect(log.getByRole('region', { name: 'ギルドの依頼' })).toContainText('依頼: Blueskyちゃん（ふたばの村 ギルド）');
  await expect(log.getByRole('region', { name: '個人の依頼' })).toContainText('(3/3)');
  await expect(log).toContainText('報告できます');
  await log.getByRole('region', { name: '個人の依頼' }).getByRole('button').first().click();
  await expect(log).toContainText('おねがい:');
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    for (const part of await log.getByRole('button').all()) {
      const b = (await part.boundingBox())!;
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(width + 1);
    }
    await page.screenshot({ path: `${SHOTS}/${stage}-list-${width}.png` });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await log.getByRole('button', { name: 'とじる', exact: true }).click();
}

test('ふたば: 救護/表情/マップ内表示 → ギルド再会/退出 → 既存直接依頼/旅立ち (#707)', async ({ page }) => {
  test.setTimeout(180_000);
  page.setDefaultTimeout(8_000);
  const town = worldOverlay().towns[0]!;
  const village = starterTownInterior(town);
  const gates = starterTownGates(town);
  // 通常会話の管理画像も実際の許可済み笑顔原本で配る（導入の行別表情とは別経路）。
  const portraitBytes = readFileSync(path.join(process.cwd(), 'e2e/fixtures/futaba/bluesky-smile.webp'));
  // 心配顔は NPC の表情画像 [sad] (worried の原本。dev・本番と同じ CID。D-DIALOGUE-006 J3)。
  const worriedBytes = readFileSync(path.join(process.cwd(), 'e2e/fixtures/futaba/bluesky-worried.webp'));
  const imageOf = (bytes: Buffer) => ({ blob: { $type: 'blob' as const, ref: { $link: cidFor(bytes) }, mimeType: 'image/webp' as const, size: bytes.length }, width: 512, height: 768 });
  const portraitImage = imageOf(portraitBytes), sadImage = imageOf(worriedBytes);
  const npcs = starterTownNpcs().map((n) => n.id === 'futaba-bluesky' ? { ...n, portraitImage, expressionImages: { sad: sadImage } } : n), quests = starterTownQuests(), scenario = starterTownScenario();
  const shop = starterTownShop(town, townShopStock(town, 0));
  setMonsterOverrides(TEST_MONSTERS); // quests の monsterId 実在検査より先に入れる (D-MONSTER-001)
  setInteriors([village], gates); setNpcs(npcs); setGameQuests(quests); setScenario(scenario); setShopOverrides([shop]);
  const elder = npcs.find((n) => n.id === 'futaba-elder')!;
  const bluesky = npcs.find((n) => n.id === 'futaba-bluesky')!;
  let state: GameState = { did: DID, activeQuests: [], power: 0, playerXp: 0, jobXp: {}, materials: {}, gear: [], x: bluesky.x, y: bluesky.y + 1,
    mapId: village.id, xpEpoch: XP_EPOCH, version: 1, updatedAt: '' };
  let cid = 'initial'; let rev = 0;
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
    throw new Error(`External request forbidden in opening story test: ${new URL(url).hostname}`);
  }) as typeof fetch;
  const records: Record<string, unknown> = {
    // モンスターはレコードだけが正 (D-MONSTER-001)。ブラウザ側もテスト用 fixture をレコードとして読む。
    'app.aozoraquest.dev.world.monsters': { monsters: TEST_MONSTERS },
    'app.aozoraquest.dev.world.npcs': { npcs },
    // 会話の文はデータだけが正 (D-DIALOGUE-006)。付録Aと同じ fixture。
    'app.aozoraquest.dev.world.dialogue': DIALOGUE_FIXTURE,
    'app.aozoraquest.dev.world.interiors': { interiors: [{ ...village, tiles: undefined, gz: Buffer.from(await encodeWorldMap(village.tiles)).toString('base64') }], gates },
    'app.aozoraquest.dev.world.quests': { quests }, 'app.aozoraquest.dev.world.scenario': { events: scenario },
    'app.aozoraquest.dev.world.shops': { shops: [shop] }, 'app.aozoraquest.test.analysis': diag,
    // 初回 (はじめから直後): そらのはね未受領 → 導入に続けて Blueskyちゃんが手渡す (#703)。
    'app.aozoraquest.test.world': { x: town.x, y: town.y, gotStarterFeather: false, regions: [town.region], visitedTowns: [], hp: null, mp: null },
  };
  // リセット (+20 付与) 直後の入場を再現する祝福マーク。初回だけ立てる (リロードで立て直さない)。
  await page.addInitScript(() => {
    if (sessionStorage.getItem('e2e-armed')) return;
    sessionStorage.setItem('e2e-armed', '1');
    sessionStorage.setItem('aq-welcome-blessing-pending', '1');
  });
  const errors: string[] = [];
  const reported: string[] = [];
  let failAcceptId: string | undefined;
  let reportResponseGate: Promise<void> | undefined;
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') { await route.abort(); return; }
    if (url.pathname === '/fixture-pds') {
      const { op, params } = route.request().postDataJSON();
      if (op === 'get') {
        // 実機と同じく管理データの NPC は遅れて届く (#703)。導入はその到着を待って絵を出す。
        if (params.collection === 'app.aozoraquest.dev.world.npcs') await new Promise((r) => setTimeout(r, 1200));
        const record = records[params.collection];
        await route.fulfill({ status: record ? 200 : 404, json: record ? { value: record, cid: 'fixture-cid' } : { error: 'RecordNotFound' } });
      } else if (op === 'put') { records[params.collection] = params.record; await route.fulfill({ json: { uri: 'at://fixture/record' } }); }
      else await route.fulfill({ json: { records: [] } });
      return;
    }
    if (!url.pathname.startsWith('/fixture-api/')) { await route.continue(); return; }
    if (url.pathname === '/fixture-api/api/npc-image') {
      const sad = url.searchParams.get('expression') === 'sad';
      const ok = url.searchParams.get('npcId') === 'futaba-bluesky' && url.searchParams.get('kind') === 'portrait' && url.searchParams.get('cid') === (sad ? sadImage : portraitImage).blob.ref.$link;
      await route.fulfill(ok ? { contentType: 'image/webp', body: sad ? worriedBytes : portraitBytes } : { status: 404, body: 'not found' });
      return;
    }
    const body = route.request().postDataJSON();
    try {
      let result: unknown;
      if (url.pathname.endsWith('/me/state')) result = { state, initialized: false };
      else if (url.pathname.endsWith('/quest/accept')) {
        if (body.questId === failAcceptId) { failAcceptId = undefined; await route.abort(); return; }
        result = await handleQuestAccept(env, DID, body.questId, NOW);
      }
      else if (url.pathname.endsWith('/quest/complete')) {
        reported.push(body.questId);
        result = await handleQuestComplete(env, DID, body.questId, NOW);
        await reportResponseGate;
      }
      else if (url.pathname.endsWith('/move')) result = await handleMove(env, DID, body.dx, body.dy, body.token, NOW);
      else throw new Error(`Unexpected fixture API ${url.pathname}`);
      await route.fulfill({ json: result });
    } catch (error) {
      const e = error as Error & { status?: number; code?: string };
      await route.fulfill({ status: e.status ?? 500, json: { error: e.code, message: e.message } });
    }
  });
  const window = page.locator('.dq-window').last();
  // 会話イラストつきの窓 (#696) は画面中央を覆うので、送りは画面上端をタップする。
  const next = () => page.locator('.aq-dialogue-pane').last().click();
  const bump = async (key: 'ArrowLeft' | 'ArrowUp') => {
    await page.keyboard.press(key);
    await expect(page.locator('.aq-dialogue-backdrop')).toBeVisible();
  };
  const reenter = async (next: Partial<GameState>) => {
    state = { ...state, ...next };
    await page.reload();
    await expect(page.getByLabel('ワールドマップ')).toBeVisible();
  };
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`http://127.0.0.1:${PORT}/e2e/fixtures/tutorial.html`);
    await expect(page.getByLabel('ワールドマップ')).toBeVisible();
    const portrait = page.getByRole('img', { name: 'Blueskyちゃんの会話イラスト' });
    // D-STORY-007: 地図は最初から黒で覆われ、？？？は逆光シルエットだけ (会話イラストなし)。
    const black = page.getByTestId('story-black');
    await expect(window).toContainText('……ここは、どこ？');
    await expect(black).toHaveCSS('opacity', '1');
    await expect(page.getByTestId('story-silhouette').locator('img')).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/prologue-void-390.png` });
    const position = await page.locator('[data-world-x]').getAttribute('data-world-x');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Tab');
    await expect(page.locator('.aq-dialogue-pane').last()).toBeFocused();
    expect(await page.locator('[data-world-x]').getAttribute('data-world-x')).toBe(position);
    await next();
    await expect(window).toContainText('やっと届いた。きみの言葉が。');
    await expect(page.locator('.aq-dialogue-pane').first()).toContainText('？？？');
    await expect(page.locator('img[alt$="の会話イラスト"]')).toHaveCount(0);
    for (let i = 0; i < 4; i++) await next();
    await expect(window).toContainText('【ギフト】ことばの ちからを授かった！');
    await page.screenshot({ path: `${SHOTS}/prologue-gift-390.png` });
    await next(); await next();
    await expect(window).toContainText('――空を、たのんだよ。');
    await next();
    await expect(window).toContainText('……あいつに、見つかる前に。');
    await expect(page.locator('.aq-dialogue-pane').first()).toContainText('？？？');
    await expect(black).toHaveCSS('opacity', '1');
    await page.screenshot({ path: `${SHOTS}/prologue-mitsukaru-390.png` });
    await next();
    await expect(window).toContainText('……聞こえる？　大丈夫？');
    await expect(black).toHaveCSS('opacity', '0');
    await expect(page.getByTestId('story-silhouette').locator('img')).toHaveCount(0);
    // reduced-motion では白い閃光を再生しない (文言が意味を担う)。
    await expect(page.getByTestId('story-flash-white')).toHaveCount(0);
    await expect.poll(() => portrait.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(512);
    await expect(portrait).toHaveAttribute('src', /expression=sad/);
    await captureMapDialogue(page, 'opening-worried');
    await next();
    await expect(window).toContainText('けがしてる……。待って、やくそうがあるから。');
    await next();
    await expect(window).toContainText('少女はやくそうを取り出し');
    await expect(portrait).toHaveCount(0);
    await captureMapDialogue(page, 'opening-narration');
    await next();
    await expect(window).toContainText('よかった……！　気がついたんだね。');
    await expect(portrait).toHaveAttribute('src', new RegExp(`cid=${portraitImage.blob.ref.$link}$`));
    await captureMapDialogue(page, 'opening-smile');
    await next();
    await expect(window).toContainText('村の前で倒れてたから、心配したよ。');
    await next();
    await expect(window).toContainText('わたしはBluesky。この村の冒険者ギルドで受付をしてるの。');
    await captureMapDialogue(page, 'introduction');
    await next();
    await expect(window).toContainText('これも持っていて。また痛くなったら使ってね。');
    await captureMapDialogue(page, 'handoff');
    await next();
    await expect(window).toContainText('やくそうを受け取った！');
    await next();
    await expect(window).toContainText('そらのはねもあげるね。');
    await next();
    await expect(window).toContainText('そらのはねを受け取った！');
    await next();
    await expect(window).toContainText('村のギルドで少し休んでいかない？');
    await captureMapDialogue(page, 'invitation');
    await next();
    await expect(window).toContainText('【ギフト】ことばの ちからであおぞらパワーが20増えた！');
    await next();
    await expect(window).toContainText('【操作ガイド】マップを');
    await expect(portrait).toHaveCount(0);
    await captureMapDialogue(page, 'guide');
    await next();
    await expect(window).toContainText('【操作ガイド】自分を');
    await next();
    await expect(window).toContainText('【操作ガイド】戦いでは');
    await next();
    await expect(page.locator('.aq-dialogue-backdrop')).toHaveCount(0);
    await expect(page.getByText('はじまりの祝福', { exact: true })).toBeVisible();
    await expect(page.getByText('はじまりの祝福', { exact: true })).toHaveCount(0, { timeout: 5_000 });
    // 建物の入口→初回再会→4メニュー→詳細/取消/受注/納品。位置は権威ドア前のまま。
    await page.screenshot({ path: `${SHOTS}/guild-door-390.png` });
    await bump('ArrowUp');
    await expect(window).toContainText('来てくれたんだね。');
    await expect(portrait).toHaveAttribute('src', /npc-image/); // 通常会話は管理画像を優先
    await captureMapDialogue(page, 'guild-reunion');
    await next();
    await expect(window).toContainText('ここが村の冒険者ギルド');
    await next();
    // 受付の「依頼を見る」「報告する」は件数つき (「依頼を見る(1)」。0件は件数なし)。
    const menuButton = (name: string) => page.getByRole('button', { name: new RegExp(`^${name}(\\(\\d+\\))?$`) });
    const choose = (name: string) => menuButton(name).click();
    await expect(page.getByRole('button', { name: '依頼を見る(1)', exact: true })).toBeVisible();
    await captureMapDialogue(page, 'guild-menu');
    await choose('依頼を見る');
    await expect(window).toContainText('道具の手入れに');
    await next();
    await expect(window).toContainText('村の道具屋');
    await next(); await next();
    await expect(window).toContainText('2こ渡します'); // fixture の依頼文 (管理データ) のまま
    await next();
    await expect(window).toContainText('おねがい: 水の魔石を2こ あつめて とどける。ごほうび: やくそう ×2 と あおぞらパワー5。');
    await next();
    // D-QUEST-WORDING-001: とどけた物は ひきとる (もらう物と読ませない)
    await expect(window).toContainText('とどけた 水の魔石 2こは ひきとるよ');
    await captureMapDialogue(page, 'guild-consumption');
    await readAll(page);
    await captureMapDialogue(page, 'guild-accept');
    await choose('やめておく');
    expect(state.activeQuests).toEqual([]);
    await choose('報告する');
    await expect(window).toContainText('いま報告できる受注中の依頼はない');
    await readAll(page);
    await choose('依頼を見る'); await readAll(page);
    await choose('受注する');
    await expect(window).toContainText('請け負った');
    expect(state.activeQuests[0]?.id).toBe('futaba-tool-care');
    await readAll(page);
    await choose('やめる');
    await reenter({ x: elder.x, y: elder.y + 1 });
    await bump('ArrowUp'); await readAll(page); await choose('はい');
    await expect.poll(() => state.activeQuests.length).toBe(2);
    state = { ...state, power: 3 };
    for (let i = 0; i < 3; i++) state = applyBattleOutcome(state, {
      outcome: 'win', monsterId: 'sky-slime', archetype: 'warrior', luk: 0, rewardSeed: 1, lossSeed: 2, rewarded: true,
    }).next;
    // Clear only fixture drops to exercise insufficient inventory; no shared PDS is involved.
    await reenter({ x: bluesky.x, y: bluesky.y + 1, materials: {} });
    expect(state.activeQuests.find(q => q.id === 'futaba-slimes')?.progress).toBe(3);
    const map = (await page.getByLabel('ワールドマップ').boundingBox())!;
    await page.mouse.click(map.x + map.width / 2, map.y + map.height / 2);
    await captureQuestLog(page, 'parallel-quests');
    await bump('ArrowUp');

    await choose('依頼を見る'); await readAll(page);
    // 1件でも一覧から選ぶ。未達も一覧に出て、選ぶと説明なしで報告 (不足表示) へ進む。
    await choose('報告する');
    await expect(window).toContainText('どの依頼を報告する？（1/1）');
    await captureMapDialogue(page, 'guild-report-list');
    await expect(page.getByRole('button', { name: /道具の手入れに/ })).toContainText('(0/2)');
    await page.getByRole('button', { name: /道具の手入れに/ }).click();
    await expect(window).toContainText('スライムのしずくを2こ');
    await next();
    await expect(window).toContainText('まだ 0/2 こ');
    await readAll(page);
    expect(state.materials['stone-water'] ?? 0).toBe(0);
    expect(state.power).toBe(0);
    await choose('話す');
    await expect(window).toContainText('おにいちゃんが、いなくなっちゃったの。');
    await readAll(page);
    await choose('やめる');
    // 隔離PDSで素材入手後を再現する。実環境の戦闘/ドロップの受入ではない。
    await reenter({ materials: { ...state.materials, 'stone-water': 2 } });
    await bump('ArrowUp');
    await choose('依頼を見る');
    for (let i = 0; i < 12 && !(await window.innerText()).includes('(2/2)'); i++) await next();
    await expect(window).toContainText('(2/2)');
    await captureMapDialogue(page, 'guild-progress');
    await readAll(page);
    const powerBefore = state.power;
    const herbsBefore = state.materials.herb ?? 0;
    await choose('報告する');
    await expect(window).toContainText('どの依頼を報告する？（1/1）');
    await page.getByRole('button', { name: /道具の手入れに/ }).click();
    await expect(window).toContainText('2こ受け取った');
    await next();
    await expect(window).toContainText('やくそう ×2とあおぞらパワー5');
    await captureMapDialogue(page, 'guild-completed');
    expect(state.materials['stone-water'] ?? 0).toBe(0);
    expect(state.materials.herb).toBe(herbsBefore + 2);
    expect(state.power).toBe(powerBefore + 5);
    expect(state.activeQuests).toEqual([{ id: 'futaba-slimes', progress: 3 }]);
    expect(state.flags ?? []).not.toContain('futaba_slimes_done');
    await readAll(page);
    const completed = structuredClone(state);
    await choose('報告する');
    await expect(window).toContainText('いま報告できる受注中の依頼はない');
    await readAll(page);
    // 達成済みの依頼は「依頼を見る」に出さない。説明 (intro) も流さない。
    await choose('依頼を見る');
    await expect(window).toContainText('いま紹介できる依頼はないよ。');
    await expect(window).not.toContainText('道具の手入れに');
    await expect(window).not.toContainText('村の道具屋');
    expect(state).toEqual(completed);
    await readAll(page);
    await choose('やめる');
    await page.keyboard.down('ArrowUp');
    await page.keyboard.down('ArrowUp');
    await page.keyboard.up('ArrowUp');
    await expect(page.locator('.aq-dialogue-backdrop')).toHaveCount(0);
    await expect(page.locator('[data-world-x]')).toHaveAttribute('data-world-x', String(bluesky.x));
    await expect(page.locator('[data-world-y]')).toHaveAttribute('data-world-y', String(bluesky.y + 1));
    const moved = page.waitForResponse((r) => r.url().endsWith('/move'));
    await page.keyboard.press('ArrowDown');
    const moveResponse = await moved;
    expect(moveResponse.status(), await moveResponse.text()).toBe(200);
    await expect(page.locator('[data-world-y]')).toHaveAttribute('data-world-y', String(bluesky.y + 2));
    await page.keyboard.press('ArrowUp');
    await expect(page.locator('[data-world-y]')).toHaveAttribute('data-world-y', String(bluesky.y + 1));
    await bump('ArrowUp');
    await expect(window).toContainText('おかえり。');
    await choose('やめる');
    // shared-data override: 新依頼を削除した管理レコードを同梱で復活させない。
    records['app.aozoraquest.dev.world.quests'] = { quests: quests.filter(q => q.id !== 'futaba-tool-care') };
    await reenter({ x: bluesky.x, y: bluesky.y + 1 });
    await bump('ArrowUp'); await choose('依頼を見る');
    await expect(window).toContainText('いま紹介できる依頼はない');
    await readAll(page); await choose('やめる');
    records['app.aozoraquest.dev.world.quests'] = { quests };
    // Reload restores the other active quest; reporting it still advances the existing story.
    await reenter({ x: elder.x, y: elder.y + 1 });
    await bump('ArrowUp');
    await expect.poll(() => state.questsDone?.includes('futaba-slimes')).toBe(true);
    await readAll(page);
    expect(state.questsDone).toContain('futaba-tool-care');
    expect(state.activeQuests).toEqual([]);
    expect(state.flags).toContain('futaba_slimes_done');
    // ⑤ 3 依頼を終えた状態 (実報告は tutorial.spec が担う) で、Blueskyちゃんが旅立ちを示す。
    await reenter({ x: bluesky.x, y: bluesky.y + 1, activeQuests: [],
      questsDone: ['futaba-slimes', 'futaba-herbs', 'futaba-wings'], flags: ['futaba_slimes_done', 'futaba_herbs_done', 'futaba_wings_done'] });
    await bump('ArrowUp');
    await expect(window).toContainText('おかえり。');
    await choose('話す');
    await expect(window).toContainText('見た？　今、空が赤く光ったの。');
    await expect(page.locator('.aq-dialogue-next')).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/04-departure-hint.png` });
    await next();
    await expect(window).toContainText('おにいちゃんの字だ。');
    await next();
    await expect(window).toContainText('ほむらの街へ向かってくれ。');
    await expect(page.locator('.aq-dialogue-next')).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/05-departure-homura.png` });
    await readAll(page);
    await choose('やめる');
    // Isolated authoring fixtures: same NPC, same title and objective, distinct IDs/rewards.
    // Shared record loading uses the production validator on both client and edge.
    const guildBase = quests.find(q => q.id === 'futaba-tool-care')!;
    const multi = ['fixture-a', 'fixture-b', 'fixture-c', 'fixture-d'].map((id, i) => ({ ...guildBase, id, reward: { power: i + 1 } }));
    setGameQuests(multi); records['app.aozoraquest.dev.world.quests'] = { quests: multi };
    await reenter({ x: bluesky.x, y: bluesky.y + 1, questsDone: [], activeQuests: multi.map(q => ({ id: q.id, progress: 0 })), materials: { 'stone-water': 2 }, power: 10 });
    await bump('ArrowUp'); await choose('報告する');
    await expect(window).toContainText('どの依頼を報告する？（1/2）');
    const beforeReports = reported.length;
    await captureQuestChoices(page, 'guild-identical-choices');
    await choose('次へ');
    await expect(page.getByRole('button', { name: /fixture-d/ })).toBeVisible();
    await choose('前へ');
    await page.getByRole('button', { name: /fixture-b/ }).click();
    await expect.poll(() => state.questsDone).toEqual(['fixture-b']);
    expect(reported.slice(beforeReports)).toEqual(['fixture-b']);
    expect(state.power).toBe(12);
    expect(state.materials['stone-water'] ?? 0).toBe(0);
    expect(state.activeQuests.map(q => q.id)).toEqual(['fixture-a', 'fixture-c', 'fixture-d']);
    await readAll(page); await choose('報告する');
    await expect(page.getByRole('button', { name: /fixture-a/ })).toContainText('(0/2)');
    await choose('戻る'); await choose('やめる');

    const direct = multi.map(q => ({ ...q, npcId: elder.id }));
    setGameQuests(direct); records['app.aozoraquest.dev.world.quests'] = { quests: direct };
    await reenter({ x: elder.x, y: elder.y + 1, questsDone: [], activeQuests: [{ id: 'fixture-a', progress: 0 }], materials: { 'stone-water': 2 } });
    await bump('ArrowUp');
    const directBefore = reported.length;
    await captureQuestChoices(page, 'direct-identical-choices');
    expect(reported.length).toBe(directBefore); // Multiple candidates never auto-report the first.
    await page.getByRole('button', { name: /fixture-b/ }).click(); await readAll(page);
    failAcceptId = 'fixture-b';
    await choose('はい');
    await expect(window).toContainText('通信に失敗しました');
    await readAll(page);
    await expect(page.getByRole('button', { name: 'はい', exact: true })).toBeVisible();
    expect(state.activeQuests).toEqual([{ id: 'fixture-a', progress: 0 }]);
    await choose('はい');
    await expect.poll(() => state.activeQuests.map(q => q.id)).toEqual(['fixture-a', 'fixture-b']);
    // Hold the selected report response until the real dialogue's input shield is checked.
    let releaseReportResponse!: () => void;
    reportResponseGate = new Promise<void>(resolve => { releaseReportResponse = resolve; });
    const reportResponse = page.waitForResponse(r => r.url().endsWith('/quest/complete'));
    try {
      await page.getByRole('button', { name: /fixture-b/ }).click();
      await expect.poll(() => reported.slice(directBefore)).toEqual(['fixture-b']);
      await expect.soft(page.locator('.aq-dialogue-backdrop')).toBeVisible({ timeout: 2_000 });
      const pendingMap = (await page.getByLabel('ワールドマップ').boundingBox())!;
      await page.mouse.click(pendingMap.x + pendingMap.width / 2, pendingMap.y + pendingMap.height / 2);
      await expect.soft(page.getByRole('dialog', { name: 'コマンド' })).toHaveCount(0, { timeout: 2_000 });
      await expect(page.locator('.aq-dialogue-backdrop')).toBeVisible({ timeout: 2_000 });
    } finally {
      releaseReportResponse();
      reportResponseGate = undefined;
    }
    await reportResponse;
    await expect(window).toContainText('2こ受け取った');
    await expect.poll(() => state.questsDone).toEqual(['fixture-b']);
    expect(reported.slice(directBefore)).toEqual(['fixture-b']);
    expect(state.activeQuests).toEqual([{ id: 'fixture-a', progress: 0 }]);
    await readAll(page); await choose('戻る');
    await expect(page.locator('.aq-dialogue-backdrop')).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    globalThis.fetch = originalFetch;
    setScenario(null); setGameQuests(null); setNpcs(null); setInteriors(null, []); setShopOverrides(null); clearMonsters();
  }
});
