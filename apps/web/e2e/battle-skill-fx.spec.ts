import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import { fixtureCacheDir, fixturePort, warmFixturePage } from './fixture-vite';

/** 戦闘のエフェクト (D-SKILLFX-001) を実ブラウザの canvas で確かめる: 相手の場所に出る・消える・タップを止めない・動きを減らす設定では出ない。 */
const PORT = fixturePort(4391);
const url = (q: string) => `http://127.0.0.1:${PORT}/e2e/fixtures/battle-skill-fx.html?${q}`;
let vite: ViteDevServer;
test.beforeAll(async ({ browser }) => {
  vite = await createServer({ cacheDir: fixtureCacheDir, configFile: false, root: process.cwd(), plugins: [react()], resolve: { alias: { '@': path.join(process.cwd(), 'src') } }, server: { host: '127.0.0.1', port: PORT, strictPort: true } });
  await vite.listen();
  await warmFixturePage(browser, url(''));
});
test.afterAll(async () => { await vite?.close(); });
test.use({ viewport: { width: 390, height: 844 } });

/** 時計を止めて始める (1 コマずつ進める)。 */
async function start(page: Page, q: string) {
  await page.goto(url(`hold=1&${q}`));
  await page.waitForSelector('body[data-ready]');
  await page.clock.install({ time: 1000 });
  await page.clock.pauseAt(2000);
  await page.evaluate(() => { dispatchEvent(new Event('go')); });
  await page.waitForSelector('[data-skill-fx]', { state: 'attached' });
}
/** その要素の上で、エフェクトの色がついている画素の割合。 */
const lit = (page: Page, sel: string, n = 0) => page.evaluate(([s, k]) => {
  const c = document.querySelector<HTMLCanvasElement>('[data-skill-fx]')!, o = c.getBoundingClientRect(), r = document.querySelectorAll(s as string)[k as number]!.getBoundingClientRect(), z = c.width / o.width;
  if (!c.width || !r.width) return 0;
  const d = c.getContext('2d')!.getImageData(Math.round((r.left - o.left) * z), Math.round((r.top - o.top) * z), Math.round(r.width * z), Math.round(r.height * z)).data;
  let on = 0; for (let i = 3; i < d.length; i += 4) if (d[i]! > 20) on++;
  return on / (d.length / 4);
}, [sel, n] as const);
const tap = async (page: Page) => { await page.locator('.dq-message').click(); await page.clock.runFor(1); };

test('ねらった敵の上に出て、となりの敵には出ず、終わると消える', async ({ page }) => {
  await start(page, 'skill=mage-flame&target=1');
  await page.clock.runFor(1000); // 出す行を打ち終える
  await tap(page);
  await page.clock.runFor(250);
  expect(await lit(page, '[data-enemy-art]', 1)).toBeGreaterThan(0.2);
  expect(await lit(page, '[data-enemy-art]', 0)).toBe(0);
  await page.clock.runFor(1500);
  expect(await lit(page, '[data-enemy-art]', 1)).toBe(0);
});
test('大きい敵は、画面の真ん中の絵の上に出る', async ({ page }) => {
  await start(page, 'big=1&enemies=1&skill=warrior-fullslash');
  await page.clock.runFor(1000);
  await tap(page);
  await page.clock.runFor(250);
  expect(await lit(page, '[data-foe-center] [data-foe-art]')).toBeGreaterThan(0.1);
});
test('エフェクトの途中でもタップで進める (待たせない)', async ({ page }) => {
  await start(page, 'skill=mage-meteor');
  await page.clock.runFor(100);
  await tap(page); // 全文
  await tap(page); // 次の行
  await expect(page.locator('.dq-message')).toContainText('ダメージ');
});
test('動きを減らす設定では何も描かない', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await start(page, 'skill=mage-meteor');
  await page.clock.runFor(200);
  expect(await lit(page, '[data-battle-overlay]')).toBe(0);
});
