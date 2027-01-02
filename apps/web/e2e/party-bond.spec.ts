import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import { fixtureCacheDir, fixturePort, warmFixturePage } from './fixture-vite';

const PORT = fixturePort(4182);

/** 仲間との きずな (D-PARTY-004) の 390px の見た目。PARTY_BOND_SHOTS を指定するとスクリーンショットを残す。 */
let vite: ViteDevServer;
test.beforeAll(async ({ browser }) => {
  vite = await createServer({ cacheDir: fixtureCacheDir, configFile: false, root: process.cwd(), plugins: [react()],
    resolve: { alias: { '@': path.join(process.cwd(), 'src') } },
    server: { host: '127.0.0.1', port: PORT, strictPort: true } });
  await vite.listen();
  await warmFixturePage(browser, `http://127.0.0.1:${PORT}/e2e/fixtures/party-bond.html`);
});
test.afterAll(async () => { await vite?.close(); });
const shots = process.env.PARTY_BOND_SHOTS;
const shot = async (page: import('@playwright/test').Page, name: string) => {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: path.join(shots, name) });
};

test('なかま一覧に ♥、つよさに きずな と つぎの ♥ まで (390px)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`http://127.0.0.1:${PORT}/e2e/fixtures/party-bond.html?view=party`);
  await expect(page.getByLabel('きずな ♥2')).toHaveText('♥♥♡');
  await expect(page.getByLabel('きずな ♥1')).toHaveText('♥♡♡');
  await expect(page.getByLabel('きずな ♥3')).toHaveText('♥♥♥');
  for (const label of ['きずな ♥2', 'きずな ♥3']) await expect(page.getByLabel(label)).toBeInViewport();
  await shot(page, 'party-list-hearts.png');
  await page.getByRole('button', { name: 'ミオの つよさ' }).click();
  await expect(page.getByText('きずな 72／150（つぎの ♥ まで 78）')).toBeVisible();
  await shot(page, 'ally-status-bond.png');
});

test('つよさの さくせん (♥3 なら めいれいさせろ も) (390px)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`http://127.0.0.1:${PORT}/e2e/fixtures/party-bond.html?view=party`);
  await page.getByRole('button', { name: 'ソラの つよさ' }).click();
  await expect(page.getByRole('radio', { name: '▸ めいれいさせろ' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'いのちだいじに' })).toBeInViewport();
  await shot(page, 'ally-tactic-select.png');
});

test('♥2 まで さくせん の欄は「きずな♥2でえらべる」(D-DEVPLAY-BUGS-002 L-03。390px)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`http://127.0.0.1:${PORT}/e2e/fixtures/party-bond.html?view=party`);
  await page.getByRole('button', { name: 'カイトの つよさ' }).click();
  await expect(page.getByText('きずな♥2でえらべる（♥3で「めいれいさせろ」も）')).toBeInViewport();
  await expect(page.getByRole('radiogroup', { name: 'さくせん' })).toHaveCount(0);
  await shot(page, 'ally-tactic-locked.png');
});

test('めいれい: 主人公の次に ソラ の窓 (とくぎはソラのもの・もどる・おまかせ) (390px)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`http://127.0.0.1:${PORT}/e2e/fixtures/party-bond.html?view=battle`);
  await expect(page.getByText('ゆうしゃ は どうする？（1/2）')).toBeVisible();
  await page.getByRole('button', { name: 'ぼうぎょ' }).click();
  await expect(page.getByText('ソラ は どうする？（2/2）')).toBeVisible();
  for (const name of ['もどる', 'おまかせ']) await expect(page.getByRole('button', { name, exact: true })).toBeInViewport();
  await expect(page.getByRole('button', { name: 'にげる' })).toHaveCount(0);
  // コマンド 5 行の窓が上へ伸びても、見出しに重ならない (D-SKILLMENU-001)
  const heading = (await page.locator('[data-ally-order-heading]').boundingBox())!;
  expect(heading.y + heading.height).toBeLessThanOrEqual((await page.locator('[data-battle-commands]').boundingBox())!.y + 0.5);
  await shot(page, 'ally-order-panel.png');
  await page.getByRole('button', { name: 'ぼうぎょ' }).click();
  await expect(page.getByTestId('sent')).toContainText('"allies":[{"id":"g:s","command":"guard"}]');
});

test('そうびの「だれの？」: ほかの人が着ている品は「ソラが そうび中」で選べない (390px)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`http://127.0.0.1:${PORT}/e2e/fixtures/party-bond.html?view=gear`);
  await expect(page.getByRole('radiogroup', { name: 'だれの？' })).toBeVisible();
  await expect(page.getByText('ソラが そうび中')).toBeInViewport();
  // そうびする前の差 (D-GEAR-DIFF-001): こんぼう+1 (こうげき 5) を持つ主人公に ナイフ は -3、かわのぼうし は +2
  await expect(page.getByTestId('gear-delta')).toHaveText(['こうげき -3', 'まもり +2']);
  await shot(page, 'gear-whose-worn.png');
  await page.getByRole('radio', { name: 'ソラ' }).click();
  await expect(page.getByRole('radio', { name: '▸ ソラ' })).toBeVisible();
  await expect(page.getByText('ゆうしゃが そうび中').first()).toBeVisible();
  // ソラは たびのつるぎ (こうげき 7) を着ている。ナイフは -5、ぼうしは +2
  await expect(page.getByTestId('gear-delta')).toHaveText(['こうげき -5', 'まもり +2']);
  for (const d of await page.getByTestId('gear-delta').all()) expect((await d.boundingBox())!.x + (await d.boundingBox())!.width).toBeLessThanOrEqual(390);
  await shot(page, 'gear-whose-ally.png');
});

test('つよさの「だれの？」: ゆうしゃ と 仲間 を切りかえる (390px)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`http://127.0.0.1:${PORT}/e2e/fixtures/party-bond.html?view=status`);
  const who = page.getByRole('radiogroup', { name: 'だれの？' });
  await expect(who.getByRole('radio')).toHaveText(['▸ ゆうしゃ', 'ミオ', 'カイト', 'ソラ']);
  for (const r of await who.getByRole('radio').all()) expect((await r.boundingBox())!.x + (await r.boundingBox())!.width).toBeLessThanOrEqual(390);
  await expect(page.getByText('こんぼう+1')).toBeVisible();
  await shot(page, 'status-whose-hero.png');
  await page.getByRole('radio', { name: 'ソラ' }).click();
  const box = page.getByRole('dialog', { name: 'ソラの つよさ' });
  await expect(box.getByText('たびのつるぎ')).toBeVisible();
  await expect(box.getByText('ぬののふく')).toBeVisible();
  await expect(box.getByText(/きずな 150／150/)).toBeVisible();
  await shot(page, 'status-whose-ally.png');
});
