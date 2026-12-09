/**
 * デッキ背景の下に敷く「遠くの景色」画像を、あおぞらワールドの本物の地図から作る (D-OG-DECK-001)。
 *
 *   pnpm tsx scripts/generate-deck-landscape.ts
 *
 * 同梱の地図 (packages/core/src/world-map-data.ts) から横長の帯を切り出し、1 タイル = 1 ピクセル、
 * 色は地図と同じ TERRAIN_COLORS のパレット PNG にする。表示側 (styles/deck-sky.css) は
 * image-rendering: pixelated で拡大し、時刻ごとの色味は CSS の重ね塗りで付ける。
 * 実行時に PDS から地図を取らないよう、成果物 (apps/web/src/assets/deck-landscape.png) はコミットする。
 * 地図を描き直したら再実行する (しなくても古い景色が出るだけで壊れない)。
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { gunzipSync, deflateSync, crc32 } from 'node:zlib';
import { WORLD_MAP_GZ_BASE64 } from '../packages/core/src/world-map-data.js';
import { BASE_PALETTE, TERRAIN_COLORS } from '../packages/core/src/world-map.js';
import { WORLD_SIZE } from '../packages/core/src/world.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'apps/web/src/assets/deck-landscape.png');

// 切り出す帯 (タイル座標)。地図の全幅 × 中央やや下 (山・森・湖・川が並ぶあたり)。
const BAND_TOP = 600;
const BAND_HEIGHT = 176;

const tiles = gunzipSync(Buffer.from(WORLD_MAP_GZ_BASE64, 'base64'));
if (tiles.length !== WORLD_SIZE * WORLD_SIZE) throw new Error(`地図の大きさが合わない: ${tiles.length}`);

const palette = BASE_PALETTE.map((t) => TERRAIN_COLORS[t]);
const width = WORLD_SIZE;
const height = BAND_HEIGHT;

// パレット PNG (color type 3, 8bit)。各行の先頭はフィルタ 0。
const raw = Buffer.alloc((width + 1) * height);
for (let y = 0; y < height; y++) {
  raw[y * (width + 1)] = 0;
  for (let x = 0; x < width; x++) {
    const index = tiles[(BAND_TOP + y) * WORLD_SIZE + x]!;
    raw[y * (width + 1) + 1 + x] = index < palette.length ? index : 0;
  }
}

const chunk = (type: string, data: Buffer): Buffer => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(width, 0);
ihdr.writeUInt32BE(height, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 3; // palette
const plte = Buffer.concat(palette.map((hex) => Buffer.from(hex.slice(1), 'hex')));

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('PLTE', plte),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);
writeFileSync(out, png);
console.log('wrote', out, `${width}x${height}`, `${png.length} bytes`);
