// @vitest-environment jsdom
/** 内部マップの範囲外のマスの絵 (D-CASTLE-002)。省略 = 山、指定 = そのパーツの絵。 */
import { afterEach, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { BASE_PALETTE, BASE_PARTS, partKey, setInteriors, setTileArt, setWorldParts, tileArtFor, type InteriorMap } from '@aozoraquest/core';
import { WorldMapLayer } from './world-map-layer';
import { pixelTile } from './world-tiles';
import { HALF, TILE } from '@/lib/world-view';

afterEach(() => { cleanup(); setInteriors(null, null); setWorldParts(BASE_PARTS); setTileArt(partKey(8), null); });

const markup = (terrain: string) => render(<svg><g>{pixelTile(terrain)}</g></svg>).container.querySelector('g')!.innerHTML;

/** (0, 0) に立ったときの、左隣 (範囲外) と足もと (範囲内) のマスの絵。 */
function drawn(map: InteriorMap) {
  setInteriors([map], []);
  const { container } = render(<svg><WorldMapLayer at={{ x: 0, y: 0, mapId: map.id }} scrollPadding={0} flags={[]} /></svg>);
  const art = (vx: number) => {
    const use = container.querySelector(`use[x="${vx * TILE}"][y="${HALF * TILE}"]`)!;
    return container.querySelector(`[id="${use.getAttribute('href')!.slice(1)}"]`)!.innerHTML;
  };
  return { outside: art(HALF - 1), inside: art(HALF) };
}

it('専用のパーツ表: 省略すると山、指定するとそのパーツの絵。中の絵は変わらない', () => {
  const castle: InteriorMap = { id: 'castle', name: '城', size: 4, tiles: new Uint8Array(16), parts: [{ terrain: 'castle-floor', name: '床', walkable: true }, { terrain: 'castle-wall', name: '壁', walkable: false }] };
  expect(drawn(castle)).toEqual({ outside: markup('mountain'), inside: markup('castle-floor') });
  expect(drawn({ ...castle, outside: 1 })).toEqual({ outside: markup('castle-wall'), inside: markup('castle-floor') });
});

it('共通パーツ: 番号ごとに描いた絵も外側に出る', () => {
  setWorldParts([...BASE_PARTS, { terrain: 'mountain', name: '石かべ', walkable: false }]);
  setTileArt(partKey(8), tileArtFor('castle-wall')!);
  const room: InteriorMap = { id: 'room', name: 'へや', size: 4, tiles: new Uint8Array(16).fill(BASE_PALETTE.indexOf('forest')) };
  expect(drawn(room).outside).toBe(markup('mountain'));
  expect(drawn({ ...room, outside: 8 })).toEqual({ outside: markup('castle-wall'), inside: markup('forest') });
});
