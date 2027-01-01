import { useEffect, useRef } from 'react';
import { CAST_MS, drawCast, drawHit, hitMs, type FxBox } from '@/lib/battle-fx/draw';
import type { LineFx } from '@/lib/battle-fx/line-fx';

interface Playing { fx: LineFx; to: FxBox; from: FxBox | undefined; start: number; ms: number; seed: number }
/** 早送りで重なっても、同時に描くのはここまで。 */
const MAX_PLAYING = 4;

const still = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 相手の絵 (味方は行) の場所を、canvas の中の座標で返す。 */
function boxOf(root: HTMLElement, canvas: HTMLElement, at: LineFx['to']): FxBox | undefined {
  const el = at.side === 'ally' ? root.querySelectorAll<HTMLElement>('[data-ally]')[at.i]
    : root.querySelectorAll<HTMLElement>('[data-enemy-art]')[at.i] ?? root.querySelector<HTMLElement>('[data-foe-art]');
  if (!el) return undefined;
  const o = canvas.getBoundingClientRect(), r = el.getBoundingClientRect();
  const x = r.left - o.left, y = r.top - o.top;
  // 味方の行は細いので、名前のうしろあたりを中心にして、行も帯で光らせる (HP の数字にはなるべくかぶせない)。
  if (at.side === 'ally') return { x: x + r.width * 0.34, y: y + r.height / 2, r: 24, row: { x, y, w: r.width, h: r.height } };
  return { x: x + r.width / 2, y: y + r.height / 2, r: Math.min(64, Math.max(30, Math.min(r.width, r.height) * 0.55)) }; // 大きい敵でも画面じゅうを白くしない
}

/**
 * 戦闘のエフェクトの層 (D-SKILLFX-001)。敵と味方の欄の上、メッセージの窓の下に敷く。タップは通す。
 * 行 (lineKey) が変わったら fx を 1 回流す。送りは待たせず、前の行の絵は重なったまま消えていく。
 * 「視差効果を減らす」の設定では何も出さない。
 */
export function SkillFxLayer({ fx, lineKey }: { fx: LineFx | null; lineKey: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const playing = useRef<Playing[]>([]);
  const raf = useRef(0);
  const last = useRef('');
  useEffect(() => () => { cancelAnimationFrame(raf.current); raf.current = 0; last.current = ''; playing.current = []; }, []);
  useEffect(() => {
    const canvas = ref.current, root = canvas?.parentElement;
    if (!fx || !canvas || !root || last.current === lineKey || still()) return;
    last.current = lineKey;
    const g = canvas.getContext('2d');
    const to = boxOf(root, canvas, fx.to);
    if (!g || !to) return;
    const seed = [...lineKey].reduce((s, ch) => (s * 31 + ch.charCodeAt(0)) % 9973, 7);
    playing.current = [...playing.current, { fx, to, from: fx.by ? boxOf(root, canvas, fx.by) : undefined, start: performance.now(), ms: fx.stage === 'cast' ? CAST_MS : hitMs(fx.look), seed }].slice(-MAX_PLAYING);
    // 大技が当たったら、敵と味方の欄を小さくゆらす (背景と文の窓は動かさない)。
    if (fx.stage === 'hit' && fx.look.tier === 3) for (const el of root.querySelectorAll<HTMLElement>('[data-battle-field], [data-foe-center]')) el.animate?.([0, -5, 4, -3, 2, 0].map((x, i) => ({ transform: `translate(${x}px, ${i % 2 ? 2 : 0}px)` })), { duration: 380 });
    if (raf.current) return;
    const frame = (now: number) => {
      const w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      playing.current = playing.current.filter((p) => now - p.start < p.ms);
      for (const p of playing.current) {
        const t = Math.max(0, (now - p.start) / p.ms);
        if (p.fx.stage === 'cast') drawCast(g, t, p.from, p.to, p.fx.look, p.fx.magic && p.fx.to.side !== p.fx.by?.side, p.seed, { w, h });
        else drawHit(g, t, p.to, p.fx.look, p.seed, { w, h });
      }
      raf.current = playing.current.length ? requestAnimationFrame(frame) : 0;
    };
    raf.current = requestAnimationFrame(frame);
  }, [fx, lineKey]);
  return <canvas ref={ref} data-skill-fx aria-hidden style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', zIndex: 1, pointerEvents: 'none' }} />;
}
