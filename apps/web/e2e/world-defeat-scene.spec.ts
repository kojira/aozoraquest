import { test, expect, type Page } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { worldOverlay, setInteriors, setNpcs, setGameQuests, setScenario } from '@aozoraquest/core';
import { fixtureCacheDir, fixturePort, warmFixturePage } from './fixture-vite';

const PORT = fixturePort(4199);

// D-DEFEAT-001: 負けたら 暗くなる → 運ばれた先の地図 → 説明。敵が見えているうちは説明を出さない。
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

const fighter = (name: string, hp: number) => ({ name, hp, maxHp: 30, mp: 5, maxMp: 5, atk: 1, def: 1, agi: 1, int: 1, luk: 1, vit: 0, guarding: false, parrying: false, charging: false, focus: 0, statuses: [], passives: [] });
type Ev = { actor: string; text: string; damage?: number; hp?: { player: number; monsters: number[] } };
const battle = (turn: number, playerHp: number, lastEvents: Ev[]) => ({
  seed: 0, turn, player: fighter('たびびと', playerHp), monster: fighter('テストスライム', 30), monsterId: 'none', outcome: 'ongoing' as string,
  playerSkill: { name: 'わざ', kind: 'smash' }, playerSkills: [{ name: 'わざ', kind: 'smash' }],
  herbs: 0, herbsUsed: 0, tonics: 0, tonicsUsed: 0, mpAttackGain: 0, mpGuardGain: 0, lastEvents,
});

/** 1 ターンで負ける戦いを始め、最後の行まで出す。 */
async function loseBattle(page: Page, scripted: boolean) {
  const town = worldOverlay().towns[0]!;
  const start = { x: town.x, y: town.y + 8 };
  setInteriors([], []); setNpcs([]); setGameQuests([]); setScenario([]);
  const state = { did: 'did:plc:tutorial', power: 5, playerXp: 0, jobXp: {}, materials: {}, gear: [], ...start, xpEpoch: 1, version: 1, updatedAt: '' };
  const records: Record<string, unknown> = {
    'app.aozoraquest.test.analysis': { archetype: 'warrior', rpgStats: { atk: 40, def: 15, agi: 15, int: 15, luk: 15 } },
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
    if (!url.pathname.startsWith('/fixture-api/')) { await route.continue(); return; }
    if (url.pathname.endsWith('/me/state')) { await route.fulfill({ json: { state, initialized: false } }); return; }
    if (url.pathname.endsWith('/move')) {
      await route.fulfill({ json: { x: start.x, y: start.y - 1, terrain: 'grass', token: 't1', encounter: { battleId: 'b1', monsterId: 'none', rewarded: true, state: battle(0, 30, []) } } });
      return;
    }
    if (url.pathname.endsWith('/battle/turn')) {
      const lost = { ...battle(1, 0, [{ actor: 'monster', text: 'テストスライムのこうげき! たびびとに 30 のダメージ', damage: 30, hp: { player: 0, monsters: [30] } }]), outcome: 'lose', ...(scripted ? { story: { scripted: true } } : {}) };
      await route.fulfill({ json: { outcome: 'lose', events: [], state: lost, token: 't2', carryHp: 30, carryMp: 5, materials: {},
        awarded: scripted ? {} : { materialsLost: ['herb', 'herb'] }, position: scripted ? { x: start.x, y: start.y - 1 } : { x: town.x, y: town.y } } });
      return;
    }
    await route.fulfill({ status: 500, json: { error: 'unexpected' } });
  });
  await page.addInitScript(() => localStorage.setItem('aq-world-onboarding-done', '1'));
  await page.goto(`http://127.0.0.1:${PORT}/e2e/fixtures/world-shell.html`);
  await expect(page.getByLabel('ワールドマップ', { exact: true })).toBeVisible();
  await page.keyboard.press('ArrowUp');
  const msg = page.locator('.dq-message');
  await expect(msg).toContainText('テストスライムがあらわれた');
  const tap = () => page.touchscreen.tap(195, 700);
  const attack = page.getByRole('button', { name: 'たたかう' });
  await expect(page.locator('.enc-reveal')).toHaveCount(0);
  await expect(async () => { await tap(); await expect(attack).toBeVisible({ timeout: 300 }); }).toPass();
  await attack.tap();
  await expect(async () => { await tap(); await expect(msg).toContainText('30 のダメージ', { timeout: 300 }); }).toPass();
  await page.waitForTimeout(1200); // 打ち終えてから送る
  return { town, tap };
}
const shot = async (page: Page, name: string) => { if (process.env.DEFEAT_SHOTS) await page.screenshot({ path: `${process.env.DEFEAT_SHOTS}/${name}.png` }); };

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`負け (${reducedMotion}): 暗くなってから地図へ移り、敵が消えたあとで説明が出る`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.emulateMedia({ reducedMotion });
    const { town, tap } = await loseBattle(page, false);
    // 説明の窓が出た瞬間に敵の画面が残っていたら記録する。
    await page.evaluate(() => {
      const w = window as unknown as { early: boolean };
      w.early = false;
      const m = window as unknown as { mid: number };
      m.mid = 0;
      const look = () => { const el = document.querySelector('[data-defeat-scene="light"]'); if (el) { const o = Number(getComputedStyle(el).opacity); if (o > 0.02 && o < 0.98) m.mid += 1; } requestAnimationFrame(look); };
      look();
      new MutationObserver(() => { if (document.body.textContent?.includes('倒れてしまった') && document.querySelector('[data-battle-field], [data-defeat-scene]')) w.early = true; }).observe(document.body, { childList: true, subtree: true, characterData: true });
    });
    await shot(page, '1');
    await tap();
    await expect(page.locator('[data-defeat-scene="dark"]')).toBeVisible();
    await page.waitForTimeout(300);
    await shot(page, '2');
    await tap(); await tap(); // 連打しても飛ばない
    await expect(page.locator('[data-defeat-scene="light"]')).toBeVisible();
    await expect(page.locator('[data-battle-field]')).toHaveCount(0);
    // 地図は一瞬で出ず、だんだん明るくなる (途中の濃さがある)。
    await expect(page.locator('[data-defeat-scene]')).toHaveCount(0);
    if (reducedMotion === 'no-preference') expect(await page.evaluate(() => (window as unknown as { mid: number }).mid)).toBeGreaterThan(3);
    const talk = page.getByText(new RegExp(`倒れてしまった.*${town.name}`)).first();
    await expect(talk).toBeAttached();
    await page.waitForTimeout(2500);
    await shot(page, '3');
    expect(await page.evaluate(() => (window as unknown as { early: boolean }).early)).toBe(false);
    await tap();
    await expect(page.getByText(/×2を落としてしまった/).first()).toBeAttached();
    await page.waitForTimeout(1500);
    await shot(page, '4');
    await tap();
    await expect(page.locator('.aq-dialogue-backdrop')).toHaveCount(0);
    await expect(page.getByLabel('ワールドマップ', { exact: true })).toBeVisible();
  });
}

test('負けが決まっている戦い: 真っ暗な画面の上で 1 行出し、送ると明るくなる', async ({ page }) => {
  test.setTimeout(60_000);
  const { tap } = await loseBattle(page, true);
  await tap();
  await expect(page.locator('[data-defeat-scene="black"]')).toBeVisible();
  await expect(page.getByText('目の前が暗くなった').first()).toBeAttached();
  await page.waitForTimeout(1500);
  await shot(page, '5');
  await tap();
  await expect(page.locator('[data-defeat-scene]')).toHaveCount(0);
  await expect(page.locator('[data-battle-field]')).toHaveCount(0);
});
