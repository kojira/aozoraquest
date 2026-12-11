import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import { fixtureCacheDir, fixturePort, warmFixturePage } from './fixture-vite';

const PORT = fixturePort(4301);

// D-PARTY-ALIGN-001 (#1182): なかまの HP/MP は 名前の長さ・数字のけたに関係なく、行どうしで同じ列にそろう (390px)。
let vite: ViteDevServer;
test.beforeAll(async ({ browser }) => {
  vite = await createServer({ cacheDir: fixtureCacheDir, configFile: false, root: process.cwd(), plugins: [react()],
    resolve: { alias: { '@': path.join(process.cwd(), 'src') } },
    server: { host: '127.0.0.1', port: PORT, strictPort: true } });
  await vite.listen();
  await warmFixturePage(browser, `http://127.0.0.1:${PORT}/e2e/fixtures/party-vitals.html`);
});
test.afterAll(async () => { await vite?.close(); });
test.use({ viewport: { width: 390, height: 844 } });
const OUT = process.env.PARTY_ALIGN_OUT ?? 'test-results/party-vitals-align';

/** 行ごとの「HP」「MP」の文字と 「/」の左端。たおれている行 (数字なし) は除く。 */
async function columns(page: Page, rowSel: string) {
  return page.locator(rowSel).evaluateAll((rows) => rows.flatMap((row) => {
    const at = (label: string) => {
      const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const i = (n.textContent ?? '').indexOf(label);
        if (i < 0) continue;
        const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + label.length);
        return Math.round(r.getBoundingClientRect().left);
      }
      return null;
    };
    const hp = at('HP'), mp = at('MP'), slash = at('/');
    return hp === null || mp === null ? [] : [{ hp, mp, slash }];
  }));
}

const views = [
  { view: 'battle', row: '[data-ally]' },
  { view: 'hud', row: '[data-hud-ally]' },
  { view: 'skill', row: '[data-vitals]' },
  { view: 'items', row: '[data-vitals]' },
];
for (const names of ['short', 'long']) for (const { view, row } of views) {
  test(`${view} (${names} な名前): HP と MP と 「/」 が 行どうしで そろう`, async ({ page }) => {
    await page.goto(`http://127.0.0.1:${PORT}/e2e/fixtures/party-vitals.html?view=${view}&names=${names}`);
    if (view === 'items') await page.getByRole('button', { name: 'つかう' }).first().click();
    await expect(page.getByText(/MP \d+\/\d+/).first()).toBeVisible();
    mkdirSync(OUT, { recursive: true });
    await page.screenshot({ path: path.join(OUT, `${view}-${names}-390.png`) });
    await expect(page.locator(row).first()).toBeVisible();
    const cols = await columns(page, row);
    expect(cols.length).toBeGreaterThanOrEqual(2);
    for (const k of ['hp', 'mp', 'slash'] as const) {
      const xs = cols.map((c) => c[k]);
      expect(Math.max(...(xs as number[])) - Math.min(...(xs as number[])), `${k} の列がずれる: ${xs.join(',')}`).toBeLessThanOrEqual(1);
    }
    // 長い名前でも 390px からはみ出さない
    for (const b of await page.locator(row).evaluateAll((els) => els.map((e) => e.getBoundingClientRect().right))) expect(b).toBeLessThanOrEqual(390);
  });
}
