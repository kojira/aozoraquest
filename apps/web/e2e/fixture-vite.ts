import type { Browser } from '@playwright/test';

// spec ごとに立てる vite (createServer) を、Playwright の並列 worker どうしでぶつけない。
// - 依存キャッシュ: 既定の node_modules/.vite を全 worker で共有すると、設定 (plugins / optimizeDeps) の違う
//   vite が同時に「Re-optimizing dependencies」で中身を入れ替え、別 worker のページが読みかけの依存を失って
//   止まる (goto の timeout や、描画されないまま expect が切れる)。worker ごとに別の場所にする。
// - port: 同じ spec を --repeat-each で並列に回しても衝突しないよう、worker ごとに 1000 ずらす。
const parallelIndex = Number(process.env.TEST_PARALLEL_INDEX ?? 0);

export function fixturePort(base: number): number {
  return base + parallelIndex * 1000;
}

export const fixtureCacheDir = `node_modules/.vite-e2e/worker-${parallelIndex}`;

/**
 * 立てたばかりの vite は、最初のページで数百のモジュールをその場で変換し、足りない依存があれば
 * 最適化し直してページを reload する。それをテスト本体 (短い goto / expect の待ち) の外で一度済ませる。
 */
export async function warmFixturePage(browser: Browser, url: string): Promise<void> {
  const page = await browser.newPage();
  try {
    await page.route('**/*', (route) => {
      const host = new URL(route.request().url()).hostname;
      return host === '127.0.0.1' || host === 'localhost' ? route.continue() : route.abort();
    });
    await page.goto(url, { timeout: 120_000 });
    await page.waitForLoadState('networkidle', { timeout: 120_000 });
  } finally {
    await page.close();
  }
}
