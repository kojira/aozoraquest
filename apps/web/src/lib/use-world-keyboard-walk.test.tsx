// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook } from '@testing-library/react';
import { VirtualStick } from '@/components/virtual-stick';
import { useWorldKeyboardWalk } from './use-world-keyboard-walk';

const HOLD_MS = 1000;

function keyboard() {
  const move = vi.fn();
  const refs = {
    wsRef: { current: {} as unknown },
    battleRef: { current: null as unknown },
    wipeRef: { current: null as unknown },
    mapAcquisitionRef: { current: false },
    waitForFreshDirectionRef: { current: false },
  };
  renderHook(() => useWorldKeyboardWalk({ move, ...refs }));
  return { move, refs };
}
const keyDown = (key: string, repeat = false) => act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key, repeat, cancelable: true })); });
const keyUp = (key: string) => act(() => { window.dispatchEvent(new KeyboardEvent('keyup', { key })); });
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

/** スティックで右に倒したまま ms 待ったときの歩数。 */
function stickStepsFor(ms: number): number {
  const onMove = vi.fn();
  const { container } = render(<VirtualStick onMove={onMove} showHint={false} />);
  const pad = container.firstElementChild as HTMLElement;
  pad.setPointerCapture = () => {};
  fireEvent.pointerDown(pad, { pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 100 });
  fireEvent.pointerMove(pad, { pointerId: 1, pointerType: 'touch', clientX: 160, clientY: 100 });
  wait(ms);
  fireEvent.pointerUp(pad, { pointerId: 1, pointerType: 'touch', clientX: 160, clientY: 100 });
  cleanup();
  return onMove.mock.calls.length;
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('useWorldKeyboardWalk (#1066 矢印キーの歩調はスティックと同じ)', () => {
  it('ArrowRight を押したままの歩数 = スティックで右に倒したままの歩数', () => {
    const touchSteps = stickStepsFor(HOLD_MS);
    const { move } = keyboard();
    keyDown('ArrowRight');
    wait(HOLD_MS);
    keyUp('ArrowRight');
    expect(touchSteps).toBe(1 + Math.floor(HOLD_MS / 170));
    expect(move).toHaveBeenCalledTimes(touchSteps);
    expect(new Set(move.mock.calls.map((c) => c[0]))).toEqual(new Set(['right']));
  });

  it('OS のキーリピートは歩数を増やさない', () => {
    const { move } = keyboard();
    keyDown('ArrowRight');
    for (let t = 0; t < HOLD_MS; t += 33) { keyDown('ArrowRight', true); wait(33); }
    keyUp('ArrowRight');
    expect(move.mock.calls.length).toBeLessThanOrEqual(1 + Math.ceil(HOLD_MS / 170));
    expect(move.mock.calls.length).toBeGreaterThanOrEqual(1 + Math.floor(HOLD_MS / 170) - 1);
  });

  it('離したら止まる / 押し替えたらその方向へ', () => {
    const { move } = keyboard();
    keyDown('ArrowRight');
    keyUp('ArrowRight');
    wait(HOLD_MS);
    expect(move).toHaveBeenCalledTimes(1);
    keyDown('ArrowUp');
    wait(200);
    keyDown('ArrowLeft');
    wait(200);
    keyUp('ArrowLeft');
    wait(200);
    keyUp('ArrowUp');
    wait(HOLD_MS);
    expect(move.mock.calls.map((c) => c[0])).toEqual(['right', 'up', 'up', 'left', 'up']);
  });

  it('止まっているところから押し直すと、すぐでも 1 押し 1 歩', () => {
    const { move } = keyboard();
    for (let i = 0; i < 5; i += 1) { keyDown('ArrowRight'); keyUp('ArrowRight'); wait(20); }
    expect(move).toHaveBeenCalledTimes(5);
  });

  it('修飾キー付き・戦闘中は歩かない', () => {
    const { move, refs } = keyboard();
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', metaKey: true })); });
    refs.battleRef.current = {};
    keyDown('ArrowRight');
    wait(HOLD_MS);
    expect(move).not.toHaveBeenCalled();
  });

  it('地図の入手のあとは、押しっぱなしのキーでは歩かず、新しく押すまで待つ', () => {
    const { move, refs } = keyboard();
    keyDown('ArrowRight');
    expect(move).toHaveBeenCalledTimes(1);
    refs.mapAcquisitionRef.current = true;
    refs.waitForFreshDirectionRef.current = true;
    wait(HOLD_MS);
    refs.mapAcquisitionRef.current = false;
    for (let i = 0; i < 10; i += 1) { keyDown('ArrowRight', true); wait(33); }
    expect(move).toHaveBeenCalledTimes(1);
    keyUp('ArrowRight');
    keyDown('ArrowRight');
    expect(move).toHaveBeenCalledTimes(2);
  });
});
