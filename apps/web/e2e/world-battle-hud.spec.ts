import { mkdirSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { XP_EPOCH, type GameState } from '../../edge/src/game-state';
import { worldOverlay, setInteriors, setNpcs, setGameQuests, setScenario } from '@aozoraquest/core';
import { fixtureCacheDir, fixturePort, warmFixturePage } from './fixture-vite';

const PORT = fixturePort(4299);

// D-BATTLE-HUD-001 (#1179): 戦闘中は 左上の HP/MP の枠を出さない (戦闘の画面にかぶっていた)。
// 主人公の HP/MP は 戦闘の味方の段に出し (1 人でも)、行ごとに変わる (#764)。決着の画面では パワーだけ出す。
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
const OUT = process.env.BATTLE_HUD_OUT ?? 'test-results/world-battle-hud';

const fighter = (name: string, hp: number) => ({ name, hp, maxHp: 30, mp: 5, maxMp: 5, atk: 1, def: 1, agi: 1, int: 1, luk: 1, vit: 0, guarding: false, parrying: false, charging: false, focus: 0, statuses: [], passives: [] });
const MATES = ['ナツメ', 'カイト', 'ソラ'];
const member = (id: string, name: string, archetype: string) => ({ id, name, archetype, star: 2, minLevel: 1, line: 'よろしく。', xp: 0 });
type Ev = { actor: string; text: string; damage?: number; hp?: { player: number; monsters: number[]; allies?: number[] } };

for (const size of [1, 4]) test(`戦闘中は上の HP/MP の枠を出さず、主人公の HP は味方の段で行ごとに変わる (${size} 人)`, async ({ page }) => {
  test.setTimeout(60_000);
  page.setDefaultTimeout(5_000);
  const town = worldOverlay().towns[0]!;
  const start = { x: town.x, y: town.y + 8 };
  setInteriors([], []); setNpcs([]); setGameQuests([]); setScenario([]);
  const mates = MATES.slice(0, size - 1);
  const party = mates.length ? { party: { ids: mates.map((_, i) => `g:${i + 1}`), members: mates.map((n, i) => member(`g:${i + 1}`, n, 'warrior')) } } : {};
  const state = { did: 'did:plc:tutorial', power: 5, playerXp: 0, jobXp: {}, materials: {}, gear: [], ...start, xpEpoch: XP_EPOCH, version: 1, updatedAt: '', ...party } as unknown as GameState;
  const battle = (turn: number, heroHp: number, monsterHp: number, lastEvents: Ev[], outcome = 'ongoing') => {
    const hero = fighter('たびびと', heroHp);
    const allies = mates.length ? { allies: [hero, ...mates.map((n) => fighter(n, 30))] } : {};
    return { seed: 0, turn, player: hero, monster: fighter('テストスライム', monsterHp), monsterId: 'none', outcome, ...allies,
      playerSkill: { name: 'わざ', kind: 'smash' }, playerSkills: [{ name: 'わざ', kind: 'smash' }],
      herbs: 0, herbsUsed: 0, tonics: 0, tonicsUsed: 0, mpAttackGain: 0, mpGuardGain: 0, lastEvents };
  };
  const hp = (player: number, monster: number) => ({ player, monsters: [monster], ...(mates.length ? { allies: [player, ...mates.map(() => 30)] } : {}) });
  const records: Record<string, unknown> = {
    'app.aozoraquest.test.analysis': { archetype: 'warrior', rpgStats: { atk: 40, def: 15, agi: 15, int: 15, luk: 15 } },
    'app.aozoraquest.test.world': { ...start, gotStarterFeather: true, regions: [town.region], visitedTowns: [], hp: null, mp: null },
  };
  let turns = 0;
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
    if (!url.pathname.startsWith('/fixture-api/')) { await route.continue(); return; }
    if (url.pathname.endsWith('/me/state')) { await route.fulfill({ json: { state, initialized: false } }); return; }
    if (url.pathname.endsWith('/move')) {
      await route.fulfill({ json: { x: start.x, y: start.y - 1, terrain: 'grass', token: 't1', encounter: { battleId: 'b1', monsterId: 'none', rewarded: true, power: 5, state: battle(0, 30, 30, []) } } });
      return;
    }
    if (url.pathname.endsWith('/battle/turn')) {
      turns++;
      if (turns === 1) await route.fulfill({ json: { outcome: 'ongoing', events: [], state: battle(1, 22, 27, [
        { actor: 'player', text: 'たびびとのこうげき! テストスライムに 3 のダメージ', damage: 3, hp: hp(30, 27) },
        { actor: 'monster', text: 'テストスライムのこうげき! たびびとに 8 のダメージ', damage: 8, hp: hp(22, 27) },
        { actor: 'monster', text: 'テストスライムは ようすを みている。', hp: hp(22, 27) }]) } });
      else await route.fulfill({ json: { outcome: 'win', events: [], state: battle(2, 22, 0, [
        { actor: 'player', text: 'たびびとのこうげき! テストスライムに 27 のダメージ', damage: 27, hp: hp(22, 0) },
        { actor: 'player', text: 'テストスライムをたおした！' }], 'win'),
        awarded: { xp: 3, powerSpent: 1 }, materials: {}, carryHp: 22, carryMp: 5 } });
      return;
    }
    await route.fulfill({ status: 500, json: { error: 'unexpected' } });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => { localStorage.setItem('aq-world-onboarding-done', '1'); localStorage.setItem('aq-world-menu-hint-done', '1'); });
  await page.goto(`http://127.0.0.1:${PORT}/e2e/fixtures/world-shell.html`);
  const map = page.getByLabel('ワールドマップ', { exact: true });
  await expect(map).toBeVisible();
  mkdirSync(OUT, { recursive: true });
  const shot = (name: string) => page.screenshot({ path: path.join(OUT, `battle-hud-${size}p-${name}-390.png`) });
  const hudBars = page.locator('[data-hud-bar]');
  // フィールドでは 左上の HP/MP の枠が出ている (変えない)。
  await expect(hudBars).toHaveCount(2);
  // 戦闘に入るとき・出るときに、HP/MP がどこにも出ていない瞬間が無い (枠 → 味方の段 → 枠)。
  await page.evaluate(() => {
    const w = window as unknown as { __vitalsGap: boolean };
    w.__vitalsGap = false;
    new MutationObserver(() => {
      if (!document.querySelector('[data-hud-bar], [data-ally]')) w.__vitalsGap = true;
    }).observe(document.body, { childList: true, subtree: true });
  });

  await page.keyboard.press('ArrowUp');
  const msg = page.locator('.dq-message');
  await expect(msg).toContainText('テストスライムがあらわれた');
  await shot('message');
  const m = (await map.boundingBox())!, foot = (await page.locator('.footer-nav').boundingBox())!;
  const black = { x: m.x + m.width / 2, y: (m.y + m.height + foot.y) / 2 };
  const next = (line: string) => page.touchscreen.tap(black.x, black.y).then(() => expect(msg).toContainText(line));
  await page.touchscreen.tap(black.x, black.y);
  const attack = page.getByRole('button', { name: 'たたかう' });
  await expect(attack).toBeVisible();
  await shot('input');

  // 戦闘中: 上の枠は出ない。主人公は味方の段の 1 行目。
  await expect(hudBars).toHaveCount(0);
  const rows = page.locator('[data-ally]');
  await expect(rows).toHaveCount(size);
  const hero = rows.first();
  await expect(hero).toContainText(/たびびと\s*HP 30\/30\s*MP 5\/5/);
  // 味方の段は 戦闘の枠の上端から使える (上の 2.7em のあきが無い)。
  const overlayTop = await page.locator('.dq-message, [data-battle-commands]').first().evaluate((el) => {
    let o: HTMLElement | null = el as HTMLElement;
    while (o && getComputedStyle(o).position !== 'absolute') o = o.parentElement;
    return o ? parseFloat(getComputedStyle(o).paddingTop) : -1;
  });
  expect(overlayTop).toBeLessThan(16);
  // 味方の段は 右上の 🔊 に かぶらない。
  const mute = (await page.locator('[data-sound-mute]').boundingBox())!;
  const row = (await rows.first().locator('..').boundingBox())!;
  expect(row.x + row.width <= mute.x || row.y >= mute.y + mute.height).toBe(true);

  // 行ごと (#764): ダメージの行で その時点の HP になり、主人公の行が揺れる。
  await attack.tap();
  await expect(msg).toContainText('たびびとのこうげき!');
  await expect(hero).toContainText('HP 30/30');
  await next('テストスライムに 3 のダメージ');
  await next('テストスライムのこうげき!');
  await expect(hero).toContainText('HP 30/30');
  await expect(hero).not.toHaveAttribute('data-hit', /.+/);
  await next('たびびとに 8 のダメージ');
  await expect(hero).toContainText('HP 22/30');
  await expect(hero).toHaveAttribute('data-hit', /.+/);
  await expect(hero).toHaveClass(/trial-hit/);
  await shot('hit');
  await next('ようすを みている');
  await expect(hero).toContainText('HP 22/30');
  await expect(hudBars).toHaveCount(0);

  // 決着: 報酬の画面では パワーだけ出す (HP/MP の枠は出さない)。
  await page.touchscreen.tap(black.x, black.y);
  await expect(attack).toBeVisible();
  await attack.tap();
  await next('テストスライムに 27 のダメージ');
  await next('テストスライムをたおした');
  await page.touchscreen.tap(black.x, black.y);
  await expect(msg).toContainText('けいけんちを3獲得');
  await expect(page.locator('[data-hud-power]')).toHaveText(/P\s*4/);
  await expect(hudBars).toHaveCount(0);
  await expect(rows).toHaveCount(size);
  await shot('result');

  // マップへ戻ると 左上の枠が戻る。
  await page.touchscreen.tap(black.x, black.y);
  await expect(rows).toHaveCount(0);
  await expect(hudBars).toHaveCount(2);
  await shot('field-after');
  expect(await page.evaluate(() => (window as unknown as { __vitalsGap: boolean }).__vitalsGap)).toBe(false);
});
