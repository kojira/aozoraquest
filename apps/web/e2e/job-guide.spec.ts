import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import { fixtureCacheDir, fixturePort, warmFixturePage } from './fixture-vite';

const PORT = fixturePort(4198);

/** ジョブのせつめい (D-JOB-GUIDE-001) の 390px。JOB_GUIDE_SHOTS を指定するとスクリーンショットを残す。 */
let vite: ViteDevServer;
test.beforeAll(async ({ browser }) => {
  vite = await createServer({ cacheDir: fixtureCacheDir, configFile: false, root: process.cwd(), plugins: [react()],
    resolve: { alias: { '@': path.join(process.cwd(), 'src') } },
    define: {
      'import.meta.env.VITE_NSID_ENV': JSON.stringify('test'),
      'import.meta.env.VITE_NSID_ROOT': JSON.stringify('app.aozoraquest'),
      'import.meta.env.VITE_EDGE_URL': JSON.stringify('/fixture-api'),
      'import.meta.env.VITE_EDGE_DID': JSON.stringify('did:web:fixture.invalid'),
    },
    server: { host: '127.0.0.1', port: PORT, strictPort: true } });
  await vite.listen();
  await warmFixturePage(browser, `http://127.0.0.1:${PORT}/e2e/fixtures/job-guide.html`);
});
test.afterAll(async () => { await vite?.close(); });
test.use({ viewport: { width: 390, height: 844 } });
const shots = process.env.JOB_GUIDE_SHOTS;
const shot = async (page: Page, name: string) => {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: path.join(shots, name) });
};
const open = (page: Page, view: string) => page.goto(`http://127.0.0.1:${PORT}/e2e/fixtures/job-guide.html?view=${view}`);
/** 横に はみ出していない (ページも、せつめいの窓の中も)。 */
async function expectNoOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  for (const el of await page.locator('[data-job-guide]').all()) {
    const over = await el.evaluate((n) => [...n.querySelectorAll('*')].some((c) => c.scrollWidth > c.clientWidth + 1 && getComputedStyle(c).overflowX === 'visible' && c.clientWidth > 0) || n.scrollWidth > n.clientWidth + 1);
    expect(over).toBe(false);
    const box = await el.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  }
}

test('つよさ: 主人公と仲間の ジョブの せつめい (390px)', async ({ page }) => {
  await open(page, 'status');
  await expect(page.getByRole('button', { name: 'ゆうしゃの ジョブの せつめい' })).toBeInViewport();
  await shot(page, 'status-hero.png');
  await page.getByRole('button', { name: 'ゆうしゃの ジョブの せつめい' }).click();
  const guide = page.getByRole('dialog', { name: 'ジョブの せつめい' });
  await expect(guide).toContainText('前に立って 味方を守る');
  await expect(guide.getByRole('button', { name: 'とじる' })).toBeInViewport();
  await expectNoOverflow(page);
  await shot(page, 'status-hero-guide.png');
  await guide.getByRole('button', { name: 'とじる' }).click();
  await page.getByRole('radio', { name: 'ミオ' }).click();
  await page.getByRole('button', { name: 'ミオの ジョブの せつめい' }).click();
  await expect(guide).toContainText('仲間みんなを 回復し、支える');
  await expect(guide).not.toContainText('目覚めの祈り');
  await expectNoOverflow(page);
  await shot(page, 'status-ally-guide.png');
});

test('ギルド: 候補の「？」(390px)', async ({ page }) => {
  await open(page, 'guild');
  const q = page.getByRole('button', { name: 'ハヤテの ジョブの せつめい' });
  await expect(q).toBeInViewport();
  // 「？」を足しても 候補の行が はみ出さない
  for (const row of await page.locator('[data-candidate]').all()) {
    const b = await row.boundingBox();
    expect(b!.x + b!.width).toBeLessThanOrEqual(390);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await shot(page, 'guild-candidates.png');
  await q.click();
  await expect(page.getByRole('dialog', { name: 'ジョブの せつめい' })).toContainText('すばやく動き');
  await expect(page.getByRole('dialog', { name: 'ジョブの せつめい' })).not.toContainText('そうび');
  await expectNoOverflow(page);
  await shot(page, 'guild-guide.png');
});

test('診断の結果に ジョブの せつめい (390px)', async ({ page }) => {
  await open(page, 'result');
  const sec = page.getByRole('region', { name: 'ジョブの せつめい' });
  await expect(sec).toContainText('巫女は こんな ジョブ');
  await expect(sec).toContainText('仲間みんなを 回復し、支える');
  await sec.scrollIntoViewIfNeeded();
  await expectNoOverflow(page);
  await shot(page, 'result-guide.png');
});

test('ジョブずかん: 16 職＋見習い (390px)', async ({ page }) => {
  await open(page, 'book');
  const book = page.getByRole('dialog', { name: 'ジョブずかん' });
  await expect(book.getByRole('button', { name: /^見習い/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await shot(page, 'book-list.png');
  await book.getByRole('button', { name: /^将軍/ }).click();
  await expect(book).toContainText('こうげき一本で');
  await expectNoOverflow(page);
  await shot(page, 'book-shogun.png');
});
