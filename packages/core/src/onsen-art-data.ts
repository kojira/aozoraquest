/**
 * 温泉の絵 (D-ONSEN-001)。湯船のマス (湯気の見える湯) と、湯船をかこむ岩。
 * 内部マップのパーツ表から地形名で引く (`interior-art-data.ts` の決まりと同じ)。
 */
import type { TileArtRecord } from './tile-art.js';
import type { WorldPart } from './world-map.js';

/** 内部マップの編集画面で足せる温泉のパーツ。湯船には入れ、岩は通れない。 */
export const ONSEN_PARTS: readonly WorldPart[] = [
  { terrain: 'onsen-water', name: '温泉の湯', walkable: true },
  { terrain: 'onsen-rock', name: '温泉の岩', walkable: false },
];

export const ONSEN_ARTS: Record<string, TileArtRecord> = {
  // 湯気の立つ青緑の湯
  'onsen-water': {
    size: 16,
    palette: ['', '#4fb3a6', '#3b978d', '#7fd0c2', '#f2fbf8', '#bfe6de'],
    pixels:
      'AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBBQUBAQEBAQEBAQEBAQEBBQUBAQEBAQEBAQEDAwEBAQUEBQEBAQEBAQEBAQEBAQEBBQQFAQEBAQEBAQEBAQEBAQEEBAUBAQEBAQEBAQEBAQEFBAQFAQICAQEBAQEBAQEFBQQEBQEBAQEBAQEBAQEFBAQEBQEBAQEBAQICAQEBBQQEBQEBAQEBAQEBAQEBAQEFBAQFAQEBAQEBAQEBAQEBAQUFBQEBAwMBAQEBAQEBAQEBAQEBAQEBAQEBAwMDAQEBAQEBAQEBAQEBAQEBAQEBAQICAgEBAQEBAQEBAQEBAQEBAQEBAQEBAQ==',
  },
  // 湯船をかこむ岩 (石畳の上)
  'onsen-rock': {
    size: 16,
    palette: ['', '#b9b2a4', '#3f3d45', '#aaa7a6', '#85828a', '#65626b'],
    pixels:
      'AQEBAQEBAQEBAQEBAQEBAQEBAQICAgICAgEBAQEBAQEBAQIDAwMEBAQCAQICAgIBAQIDAwQEBAQEBAIDAwQEAgECAwQEBAQEBAQCAwQEBAIBAgQEBAQEBAUEAgQEBAUCAQIEBAQEBAUFBAIEBAUFAgECAgQEBQUFAgICAgUFAgIBAgMCAgICAgMDAwQCAgIBAgMDBAQCAwMDBAQEBAICAQIDBAQEAgMEBAQEBAQEAgECBAQEBQIEBAQEBAQFBAIBAgQEBQUCBAQEBAQFBQQCAQECBQUCAgQEBAUFBQUCAgEBAQICAgECAgICAgICAgEBAQEBAQEBAQEBAQEBAQEBAQ==',
  },
};
