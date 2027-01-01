// @vitest-environment jsdom
/**
 * しらべる (D-CHEST-001 §5・§6): 無料のマスではパワー 0 でも止めずに edge へ送り、
 * 応答の文言・openedSpots・装備の個体を写す。有料のマスはパワー不足で止める。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { Agent } from '@atproto/api';
import { setStory } from '@aozoraquest/core';

const search = vi.hoisted(() => vi.fn());
const item = vi.hoisted(() => vi.fn());
vi.mock('@/lib/world-server', async (orig) => ({ ...(await orig<typeof import('@/lib/world-server')>()), serverSearch: search, serverItem: item }));

import { useWorldFieldItems } from './use-world-field-items';
import { useWorldInventory } from './use-world-inventory';
import { WorldServerError } from './world-server';

function setup(at: { mapId: string; x: number; y: number }, combat: { maxHp: number; maxMp: number } | null = null, hp: number | null = null) {
  const msgs: Array<string | null> = [];
  const setCraftedPieces = vi.fn();
  const hook = renderHook(() => {
    const inventory = useWorldInventory();
    const items = useWorldFieldItems({
      agent: {} as Agent, did: 'did:test', combat, inventory,
      wsRef: { current: { ...at, hp, mp: null, lastTown: null, regions: [], visitedTowns: [], gotStarterFeather: true } },
      setWs: () => {}, setNotice: () => {}, scheduleSave: () => {}, moveBusyRef: { current: false }, tokenRef: { current: undefined },
      flagsRef: { current: [] }, pendingNoticesRef: { current: [] }, serverPowerRef: { current: 0 }, setServerPower: () => {},
      setSearchMsg: (m) => { msgs.push(typeof m === 'function' ? null : m); }, setFeatherOpen: () => {}, setWipe: () => {},
      fieldItemBlocked: () => false, setCraftedPieces, setParty: () => {},
    });
    return { inventory, items };
  });
  return { hook, msgs, setCraftedPieces };
}

describe('useWorldFieldItems の しらべる (宝箱・キラキラ)', () => {
  beforeEach(() => setStory({ placedItems: [{ id: 'c1', mapId: 'v', x: 1, y: 1, kind: 'chest', rewards: [{ equipment: 'wp-knife' }] }] }));
  afterEach(() => { setStory(null); search.mockReset(); });

  it('宝箱のマスはパワー 0 でも止めず、文言・openedSpots・個体を写す', async () => {
    search.mockResolvedValue({ found: null, materials: {}, power: 0, placed: { kind: 'chest', rewards: [{ equipment: 'wp-knife' }] }, openedSpots: ['c1'], pieces: [{ rkey: 'chest-c1', itemId: 'wp-knife', level: 0 }] });
    const { hook, msgs, setCraftedPieces } = setup({ mapId: 'v', x: 1, y: 1 });
    await act(() => hook.result.current.items.searchHere());
    expect(search).toHaveBeenCalledOnce();
    expect(msgs.at(-1)).toBe('宝箱を開けた！ ナイフを手に入れた！（そうびで確認）');
    expect(hook.result.current.inventory.openedRef.current).toEqual(['c1']);
    expect(setCraftedPieces).toHaveBeenCalledWith([{ rkey: 'chest-c1', itemId: 'wp-knife', level: 0, at: '' }]);
  });

  it('長く止まって位置が古いと断られたら、理由をそのまま出し、次は新しい鍵で送る', async () => {
    search.mockRejectedValue(new WorldServerError('1 歩あるいてから しらべよう。', 409, 'position_expired'));
    const { hook, msgs } = setup({ mapId: 'v', x: 1, y: 1 });
    await act(() => hook.result.current.items.searchHere());
    expect(msgs.at(-1)).toBe('1 歩あるいてから しらべよう。');
    await act(() => hook.result.current.items.searchHere());
    expect(search.mock.calls[1]![2]).not.toBe(search.mock.calls[0]![2]);
  });

  it('開封済みの宝箱もパワー 0 で送り「からっぽだ。」。置きアイテムの無いマスはパワー不足で止める', async () => {
    search.mockResolvedValue({ found: null, materials: {}, power: 0, placedState: 'empty' });
    const { hook, msgs } = setup({ mapId: 'v', x: 1, y: 1 });
    hook.result.current.inventory.openedRef.current = ['c1'];
    await act(() => hook.result.current.items.searchHere());
    expect(msgs.at(-1)).toBe('からっぽだ。');
    const other = setup({ mapId: 'v', x: 5, y: 5 });
    await act(() => other.hook.result.current.items.searchHere());
    expect(search).toHaveBeenCalledOnce();
    expect(other.msgs.at(-1)).toMatch(/^パワーが足りない/);
  });
});

describe('フィールドの やくそう (D-HEAL-RANGE-001)', () => {
  afterEach(() => item.mockReset());

  it('回復の量は サーバーの応答 (healed) を出す。画面では決めない', async () => {
    item.mockResolvedValue({ carryHp: 13, materials: { herb: 1 }, healed: 11 });
    const { hook } = setup({ mapId: 'w', x: 0, y: 0 }, { maxHp: 40, maxMp: 10 }, 2);
    act(() => { hook.result.current.inventory.setHerbStock(2); });
    let said: string | void = undefined;
    await act(async () => { said = await hook.result.current.items.useHerbOnField(); });
    expect(item).toHaveBeenCalledWith(expect.anything(), 'herb');
    expect(said).toBe('やくそうを使った! HPが11回復。');
    expect(hook.result.current.inventory.herbStock).toBe(1);
  });
});
