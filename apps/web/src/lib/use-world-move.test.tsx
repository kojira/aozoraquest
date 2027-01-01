// @vitest-environment jsdom
/**
 * 歩くときにサーバーの返事を待って止まらない (D-MOVE-PERF-001)。
 * 本物の useWorldMove と歩調 (walk-pace) を fake timer で動かし、サーバーだけ遅い偽物にする。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { Agent } from '@atproto/api';
import { WORLD_SIZE, setNpcs, setWorldMap } from '@aozoraquest/core';
import { createWalkPacer, WALK_STEP_INTERVAL_MS } from './walk-pace';
import type { ServerMoveResult } from './world-server';
import type { Vitals } from './world-view';

const serverMove = vi.hoisted(() => vi.fn());
vi.mock('@/lib/world-server', async (orig) => ({ ...(await orig<typeof import('@/lib/world-server')>()), serverMove, worldServerEnabled: true }));
vi.mock('@/lib/world-state', async (orig) => ({ ...(await orig<typeof import('@/lib/world-state')>()), saveWorldState: vi.fn() }));

import { POSITION_RESYNCED_NOTICE, useWorldMove } from './use-world-move';
import { WorldServerError } from './world-server';

const START = { x: 100, y: 100 };
const ENCOUNTER = { battleId: 'b1', monsterId: 'm', rewarded: true, power: 19, jobXp: 2241, state: { player: { name: 'p', hp: 1, maxHp: 1, mp: 0, maxMp: 0 }, monster: { name: 'm', hp: 1, maxHp: 1, mp: 0, maxMp: 0 }, monsterId: 'm', outcome: 'ongoing', turn: 0, lastEvents: [] } };

/** 返事に latencyMs かかるサーバー。サーバーの位置はトークンが運ぶ (本物と同じく、届いた順に 1 マスずつ進む)。 */
function fakeServer(latencyMs: number, opts: { encounterOnStep?: number; failOnStep?: number } = {}) {
  let served = 0;
  serverMove.mockImplementation((_agent: Agent, dx: number, dy: number, token?: string) => {
    const from = token ? (JSON.parse(token) as { x: number; y: number }) : START;
    const n = ++served;
    return new Promise<ServerMoveResult>((resolve, reject) => setTimeout(() => {
      if (n === opts.failOnStep) { reject(new WorldServerError('通信に失敗しました', 0, 'network')); return; }
      const at = { x: from.x + dx, y: from.y + dy };
      resolve({ ...at, terrain: 'plains', token: JSON.stringify(at), ...(n === opts.encounterOnStep ? { encounter: ENCOUNTER as never } : {}) });
    }, latencyMs));
  });
  return { served: () => served };
}

function setup() {
  const ws: { current: Vitals | null } = { current: { ...START, hp: null, mp: null, lastTown: null, regions: [], visitedTowns: [], gotStarterFeather: true } };
  const battleRef = { current: null as unknown };
  const setWipe = vi.fn();
  const notices: Array<string | null> = [];
  const moveBusyRef = { current: false };
  const walkingRef = { current: false };
  const synced: unknown[] = [];
  const talkedTo: string[] = [];
  const { result } = renderHook(() => useWorldMove({
    agent: {} as Agent, did: 'did:test', wsRef: ws, setWs: () => {}, setScrollStep: () => {},
    // world.tsx の moveBlocked と同じ: 戦闘中と、歩き以外のサーバー操作の最中は動かない。
    inputBlocked: () => !!battleRef.current || (moveBusyRef.current && !walkingRef.current),
    moveBusyRef, walkingRef, tokenRef: { current: undefined }, flagsRef: { current: [] }, materialsRef: { current: {} },
    guildExitBlockedRef: { current: false }, mapAcquisitionRef: { current: false }, waitForFreshDirectionRef: { current: false },
    battleRef: battleRef as never, setBattle: (b) => { battleRef.current = typeof b === 'function' ? null : b; }, setWipe, setDoorFade: () => {},
    setNotice: (n) => { notices.push(typeof n === 'function' ? null : n); }, setMapAcquisition: () => {}, setNpcTalk: () => {},
    openDirectNpc: (npc) => { talkedTo.push(npc.id); }, openInn: () => {}, openShrine: () => {}, openCasino: () => {}, resetShopView: () => {}, setShopOpen: () => {}, scheduleSave: () => {},
    onEncounterSync: (e) => { synced.push(e); },
  }));
  /** 右を押したまま ms 歩く。画面の x が変わった時刻を返す。 */
  const holdRight = async (ms: number) => {
    const moves: number[] = [];
    let lastX = ws.current!.x;
    const pacer = createWalkPacer((dir) => { act(() => result.current(dir)); });
    pacer.setDir('right', true);
    for (let t = 0; t <= ms; t += 10) {
      if (ws.current!.x !== lastX) { moves.push(t); lastX = ws.current!.x; }
      await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    }
    pacer.stop();
    return moves;
  };
  /** 1 回押して離す (矢印キーのタップ)。 */
  const tap = (dir: 'left' | 'right') => { act(() => result.current(dir)); };
  return { ws, battleRef, setWipe, notices, moveBusyRef, holdRight, synced, talkedTo, tap };
}

beforeEach(() => {
  vi.useFakeTimers();
  setWorldMap({ tiles: new Uint8Array(WORLD_SIZE * WORLD_SIZE), size: WORLD_SIZE }); // 一面の草原
});
afterEach(() => { vi.useRealTimers(); setWorldMap(null); setNpcs(null); serverMove.mockReset(); });

describe('useWorldMove: 返事を待たずに歩く (D-MOVE-PERF-001)', () => {
  it('返事に 400ms かかるサーバーでも、押したままの歩きは歩調どおり 170ms ごとに進む (止まらない)', async () => {
    fakeServer(400);
    const { holdRight, ws } = setup();
    const moves = await holdRight(1000);
    const gaps = moves.slice(1).map((t, i) => t - moves[i]!);
    expect(moves.length).toBe(1 + Math.floor(1000 / WALK_STEP_INTERVAL_MS));
    expect(Math.max(...gaps)).toBeLessThanOrEqual(WALK_STEP_INTERVAL_MS + 10);
    // 送るのは順番どおり 1 本ずつ (返事を待ってから次。トークンがつながる)。
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(ws.current!.x).toBe(START.x + moves.length);
    expect(serverMove).toHaveBeenCalledTimes(moves.length);
    for (const [i, call] of serverMove.mock.calls.entries()) {
      expect(call[3]).toBe(i === 0 ? undefined : JSON.stringify({ x: START.x + i, y: START.y }));
    }
  });

  it('列の途中の 3 歩目で遭遇が返ったら、3 歩目のマスで止まり、後ろの歩きは送らずに戦闘を始める', async () => {
    const server = fakeServer(400, { encounterOnStep: 3 });
    const { holdRight, ws, setWipe, battleRef, synced } = setup();
    await holdRight(1500);
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(ws.current!.x).toBe(START.x + 3);
    expect(server.served()).toBe(3);
    expect(battleRef.current).toMatchObject({ battleId: 'b1' });
    expect(setWipe).toHaveBeenCalledWith('cover');
    // 遭遇の応答の権威のパワーと XP を HUD へ渡す (D-EARLY-003 I-05・I-12)。
    expect(synced).toEqual([expect.objectContaining({ power: 19, jobXp: 2241 })]);
  });

  it('2 歩目の送信が失敗したら、最後にサーバーが認めた 1 歩目の位置へ戻す', async () => {
    fakeServer(400, { failOnStep: 2 });
    const { holdRight, ws, notices, moveBusyRef } = setup();
    await holdRight(700);
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(ws.current!.x).toBe(START.x + 1);
    expect(notices).toContain('サーバーが応答しない。少し待ってからもう一度。');
    expect(moveBusyRef.current).toBe(false);
  });
});

describe('useWorldMove: 長く止まったあと、サーバーの保存の位置に合わせる (D-DEVPLAY-BUGS-004 M-R7)', () => {
  it('resynced が返ったら、画面の場所と地図を返事に合わせ、一言出す (後ろの歩きは送らない)', async () => {
    const at = { mapId: 'cave', x: 5, y: 9 };
    serverMove.mockResolvedValue({ ...at, terrain: 'plains', token: 't2', resynced: true });
    const { tap, ws, notices, moveBusyRef } = setup();
    tap('right');
    tap('right');
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(ws.current).toMatchObject(at);
    expect(notices.at(-1)).toBe(POSITION_RESYNCED_NOTICE);
    expect(serverMove).toHaveBeenCalledTimes(1);
    expect(moveBusyRef.current).toBe(false);
  });

  it('画面で進めた先と保存の位置がたまたま同じでも、止めて一言出す', async () => {
    serverMove.mockResolvedValue({ x: START.x + 1, y: START.y, terrain: 'plains', token: 't2', resynced: true });
    const { tap, notices } = setup();
    tap('right');
    tap('right');
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(serverMove).toHaveBeenCalledTimes(1);
    expect(notices.at(-1)).toBe(POSITION_RESYNCED_NOTICE);
  });
});

describe('useWorldMove: 歩きの返事を待つ間に NPC へぶつかった 1 回の押下を捨てない (D-E2E-OPENING-001)', () => {
  const VILLAGER = { id: 'villager', name: 'むらびと', x: START.x + 2, y: START.y, lines: ['やあ'] };
  beforeEach(() => { setNpcs([VILLAGER]); });

  it('1 歩進んですぐ NPC の方へ 1 回押すと、返事で思ったマスに着いたあと 1 度だけ話しかける', async () => {
    fakeServer(400);
    const { tap, talkedTo, ws } = setup();
    tap('right');
    expect(ws.current!.x).toBe(START.x + 1); // 返事を待たずに進む (D-MOVE-PERF-001)
    tap('right'); // まだ返事が来ていない: ここでは話しかけない
    expect(talkedTo).toEqual([]);
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(talkedTo).toEqual(['villager']);
    expect(ws.current!.x).toBe(START.x + 1);
    expect(serverMove).toHaveBeenCalledTimes(1);
  });

  it('返事の前に別の方向を押したら、あとの入力が勝ち、NPC には話しかけない', async () => {
    fakeServer(400);
    const { tap, talkedTo } = setup();
    tap('right');
    tap('right');
    tap('left');
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(talkedTo).toEqual([]);
  });

  it('その 1 歩で遭遇したら、NPC には話しかけず戦闘を始める', async () => {
    fakeServer(400, { encounterOnStep: 1 });
    const { tap, talkedTo, battleRef } = setup();
    tap('right');
    tap('right');
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(battleRef.current).toMatchObject({ battleId: 'b1' });
    expect(talkedTo).toEqual([]);
  });

  it('その 1 歩が失敗して戻されたら、NPC には話しかけない', async () => {
    fakeServer(400, { failOnStep: 1 });
    const { tap, talkedTo, ws } = setup();
    tap('right');
    tap('right');
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(ws.current!.x).toBe(START.x);
    expect(talkedTo).toEqual([]);
  });
});
