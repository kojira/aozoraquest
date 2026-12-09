/**
 * 共有用 OG 画像 (1200×630) を生成して apps/web/public/og.png に保存する (D-OG-DECK-001)。
 *
 *   node scripts/generate-og-image.mjs
 *
 * 構成: 斜めの空グラデ + 白いパネル (精霊アイコン・タイトル・ひとこと・ステータスの札・
 * 「あおぞらワールド」の札・URL) + 右にジョブのカード絵 2 枚 (apps/web/public/card-art の
 * mage / miko)。絵はリポジトリ内のカード絵と spirit-icon.tsx の SVG だけを使う。
 * playwright で 1200×630 を screenshot する。
 *
 * 画像を変えたら apps/web/index.html の og:image / twitter:image の `?v=` を上げること
 * (Bluesky / X / Discord は同じ URL の画像をキャッシュし続ける)。
 *
 * 注意: フォントはアプリと同じ Hiragino Maru Gothic ProN (macOS 専用)。再生成は macOS で
 * 行うこと。Linux/CI では Noto Sans JP 以降に落ちて字形が変わる。成果物 (og.png) は
 * コミット済みなので通常は再生成不要。
 */
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'apps/web/public/og.png');
const cardArt = (job) =>
  `data:image/jpeg;base64,${readFileSync(path.join(root, `apps/web/public/card-art/${job}.jpg`)).toString('base64')}`;

// 精霊アイコン (spirit-icon.tsx の SVG を 0..100 viewBox のまま流用)
const spirit = (size) => `
<svg viewBox="0 0 100 100" width="${size}" height="${size}" style="display:block">
  <circle cx="50" cy="54" r="44" fill="rgba(159,215,255,0.28)"/>
  <g fill="#f6fbff">
    <circle cx="32" cy="58" r="18"/><circle cx="50" cy="48" r="24"/><circle cx="68" cy="58" r="18"/>
    <ellipse cx="50" cy="66" rx="30" ry="14"/>
  </g>
  <ellipse cx="50" cy="72" rx="26" ry="4" fill="rgba(35,70,120,0.18)"/>
  <circle cx="35" cy="58" r="4" fill="#ffb8c5" opacity="0.6"/>
  <circle cx="65" cy="58" r="4" fill="#ffb8c5" opacity="0.6"/>
  <ellipse cx="42" cy="52" rx="2.2" ry="3" fill="#1c2b44"/>
  <ellipse cx="58" cy="52" rx="2.2" ry="3" fill="#1c2b44"/>
  <circle cx="43" cy="51" r="0.8" fill="#fff"/><circle cx="59" cy="51" r="0.8" fill="#fff"/>
  <path d="M 46 60 Q 50 62.5 54 60" stroke="#1c2b44" stroke-width="1.4" fill="none" stroke-linecap="round"/>
</svg>`;

const cloud = (width, opacity) => `
<svg viewBox="0 0 200 80" width="${width}" style="display:block">
  <g fill="#fff" opacity="${opacity}">
    <circle cx="60" cy="48" r="28"/><circle cx="100" cy="36" r="36"/><circle cx="145" cy="50" r="24"/>
    <rect x="34" y="48" width="140" height="28" rx="14"/>
  </g>
</svg>`;

// ステータス色は base.css の --color-atk 等。白文字が読めるよう AGI/LUK はやや濃くする。
const chips = [
  ['ATK', '#f2602f'],
  ['DEF', '#2f8fe8'],
  ['AGI', '#d98e0b'],
  ['INT', '#8e66e8'],
  ['LUK', '#ec4f8c'],
];

const html = `<!doctype html><html><head><meta charset="utf-8">
<style>
  * { margin: 0; box-sizing: border-box; }
  html, body { width: 1200px; height: 630px; }
  .og {
    width: 1200px; height: 630px; position: relative; overflow: hidden;
    font-family: 'Hiragino Maru Gothic ProN', 'Hiragino Maru Gothic Pro', 'Noto Sans JP', sans-serif;
    -webkit-font-smoothing: antialiased;
    background:
      radial-gradient(520px 320px at 86% 18%, rgba(255,255,255,0.35), rgba(255,255,255,0) 70%),
      linear-gradient(135deg, #3a9be0 0%, #6fbde9 48%, #c6e8f4 100%);
  }
  .cloud { position: absolute; }
  .panel {
    position: absolute; left: 52px; top: 52px; bottom: 52px; width: 712px;
    background: #f7fbff; border-radius: 28px; padding: 46px 50px 0;
    box-shadow: 0 22px 50px rgba(10,50,100,0.28);
  }
  .brand { display: flex; align-items: center; gap: 14px; }
  .brand .icon { flex: 0 0 auto; }
  /* 丸ゴは W4 しかないので、同色の細い縁取りで太さを足す (ぼやけない範囲) */
  .title { font-size: 64px; line-height: 1; color: #123a6b; white-space: nowrap; letter-spacing: 0.01em;
    -webkit-text-stroke: 1.6px #123a6b; }
  .tag { margin-top: 28px; font-size: 35px; line-height: 1.5; color: #15212c; letter-spacing: 0; white-space: nowrap;
    -webkit-text-stroke: 0.7px #15212c; }
  .tag b { font-weight: inherit; color: #1f6fb2; -webkit-text-stroke-color: #1f6fb2; }
  .chips { margin-top: 26px; display: flex; gap: 10px; flex-wrap: wrap; }
  .chip { font-size: 24px; line-height: 1; padding: 10px 17px; border-radius: 999px; color: #fff;
    -webkit-text-stroke: 0.5px #fff; letter-spacing: 0.03em; }
  .world { margin-top: 14px; display: inline-flex; align-items: center; gap: 8px; font-size: 25px; line-height: 1;
    padding: 11px 20px; border-radius: 999px; color: #fff; background: #2e8350; -webkit-text-stroke: 0.5px #fff; }
  .url { position: absolute; left: 50px; bottom: 36px; font-size: 26px; color: #4d5e6d; letter-spacing: 0.02em;
    -webkit-text-stroke: 0.4px #4d5e6d; }
  .card { position: absolute; width: 236px; height: 388px; border-radius: 16px; border: 7px solid #fff;
    background-size: cover; background-position: center 22%;
    box-shadow: 0 18px 36px rgba(10,40,90,0.35); }
</style></head>
<body>
  <div class="og">
    <div class="cloud" style="left:930px;top:6px">${cloud(210, 0.8)}</div>
    <div class="cloud" style="left:1040px;top:520px">${cloud(170, 0.55)}</div>
    <div class="card" style="background-image:url(${cardArt('mage')});left:790px;top:118px;transform:rotate(-8deg)"></div>
    <div class="card" style="background-image:url(${cardArt('miko')});left:930px;top:86px;transform:rotate(6deg)"></div>
    <div class="panel">
      <div class="brand"><div class="icon">${spirit(88)}</div><div class="title">あおぞらくえすと</div></div>
      <div class="tag">Bluesky の投稿から、<br>今のあなたを<b>ジョブ</b>と<b>ステータス</b>に。</div>
      <div class="chips">${chips.map(([label, color]) => `<span class="chip" style="background:${color}">${label}</span>`).join('')}</div>
      <div class="world">RPG の世界「あおぞらワールド」</div>
      <div class="url">aozoraquest.app</div>
    </div>
  </div>
</body></html>`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.locator('.og').screenshot({ path: out });
  console.log('wrote', out);
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser.close();
}
