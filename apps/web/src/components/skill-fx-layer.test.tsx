// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { battleLineFx } from '@/lib/battle-fx/line-fx';
import { SkillFxLayer } from './skill-fx-layer';

// 描いた中身は e2e (battle-skill-fx.spec.ts)。ここは、いつ始まり、いつ止まるかだけ。
const fx = () => battleLineFx([{ actor: 'player', text: 'しずけさ', fx: { kind: 'heal', to: { side: 'ally', i: 0 } } }])[0]!;
const view = (key: string) => <div><div data-ally /><SkillFxLayer fx={fx()} lineKey={key} /></div>;
let queue: Map<number, FrameRequestCallback>;
let clears: number;
beforeEach(() => {
  queue = new Map(); clears = 0;
  let id = 0;
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { queue.set(++id, cb); return id; });
  vi.stubGlobal('cancelAnimationFrame', (n: number) => { queue.delete(n); });
  const g = new Proxy({}, { get: (_t, k) => (k === 'clearRect' ? () => { clears++; } : () => ({ addColorStop() {} })), set: () => true });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(g as never);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const tick = (at: number) => { const now = [...queue.values()]; queue.clear(); now.forEach((cb) => cb(at)); };

it('終わったら消して止まり、同じ行を描き直しても、もう一度は出さない。次の行では出す', () => {
  const v = render(view('a'));
  expect(queue.size).toBe(1);
  tick(performance.now() + 5000);
  expect([queue.size, clears]).toEqual([0, 1]);
  v.rerender(view('a')); // fx は毎回新しいオブジェクト
  expect(queue.size).toBe(0);
  v.rerender(view('b'));
  expect(queue.size).toBe(1);
});
it('途中で戦闘の画面が無くなったら、描くのをやめる', () => {
  const v = render(view('a'));
  v.unmount();
  expect(queue.size).toBe(0);
});
