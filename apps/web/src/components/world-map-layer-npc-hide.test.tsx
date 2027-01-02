// @vitest-environment jsdom
/** 立ち去った NPC の描き方 (D-HOMURA-SHOW-001 / D-CASTLE-001)。省略なら黒い跡、hideMark: 'none' なら何も描かない。 */
import { afterEach, describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { npcAt, setNpcs, WORLD_MAP_ID, type NpcDef } from '@aozoraquest/core';
import { WorldMapLayer } from './world-map-layer';

const AT = { x: 211, y: 341 };
const NPC: NpcDef = { id: 'someone', name: 'だれか', x: 212, y: 341, lines: ['やあ'], hideFlags: ['gone'] };
const draw = (flags: string[]) => render(<svg><WorldMapLayer at={AT} scrollPadding={0} flags={flags} /></svg>).container;
/** NPC が居ないときの地図 (これと同じなら、その NPC のものは何も描かれていない)。 */
const emptyMap = () => { setNpcs(null); return draw([]).innerHTML; };

afterEach(() => setNpcs(null));

describe('WorldMapLayer の立ち去った NPC', () => {
  it('hideMark を省くと黒い跡を描く', () => {
    setNpcs([NPC]);
    expect(draw(['gone']).querySelector('[data-npc-gone="someone"]')).not.toBeNull();
  });

  it("hideMark: 'none' は、立ち去る前は本人を描き、立ち去ったあとは何も描かない。マスには居るまま", () => {
    const empty = emptyMap();
    setNpcs([{ ...NPC, hideMark: 'none' }]);
    const before = draw([]);
    expect(before.innerHTML).not.toBe(empty);
    expect(before.querySelector('[data-npc-gone]')).toBeNull();
    expect(draw(['gone']).innerHTML).toBe(empty);
    expect(npcAt(WORLD_MAP_ID, NPC.x, NPC.y)?.id).toBe('someone');
  });
});
