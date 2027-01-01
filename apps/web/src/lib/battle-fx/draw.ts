/**
 * エフェクトの絵 (D-SKILLFX-001)。どれも「時刻 t (0〜1) と乱数の種 → 1 コマ」の関数で、状態を持たない。
 * 画像は使わず canvas 2D だけで描く。強い点滅はさせない (光は 1 回だけ、ゆっくり消える)。
 */
import type { FxLook, FxShape } from './looks';

/** 当たる場所。r は絵の半径の目安。row = 味方の細い行 (帯も光らせる)。 */
export interface FxBox { x: number; y: number; r: number; row?: { x: number; y: number; w: number; h: number } | undefined }
type G = CanvasRenderingContext2D;
interface Pen { g: G; t: number; b: FxBox; c: string; tier: number; rnd: (i: number, k?: number) => number }

const TAU = Math.PI * 2;
const WHITE = '255,255,255';
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const out = (t: number) => 1 - (1 - clamp(t)) ** 3;
/** a で出きって b から消える。 */
const env = (t: number, a: number, b: number) => (t <= 0 || t >= 1 ? 0 : clamp(t / a) * clamp((1 - t) / (1 - b)));
const random = (seed: number) => (i: number, k = 0): number => {
  const s = Math.sin(seed * 12.9898 + i * 78.233 + k * 37.719) * 43758.5453;
  return s - Math.floor(s);
};

function glow(g: G, x: number, y: number, r: number, c: string, a: number): void {
  if (a <= 0.01 || r <= 0) return;
  const grad = g.createRadialGradient(x, y, 0, x, y, r);
  grad.addColorStop(0, `rgba(${c},${a})`);
  grad.addColorStop(0.4, `rgba(${c},${a * 0.45})`);
  grad.addColorStop(1, `rgba(${c},0)`);
  g.fillStyle = grad;
  g.fillRect(x - r, y - r, r * 2, r * 2);
}
function line(g: G, pts: ReadonlyArray<readonly [number, number]>, w: number, c: string, a: number): void {
  if (a <= 0.01) return;
  g.strokeStyle = `rgba(${c},${a})`;
  g.lineWidth = w;
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.stroke();
}
/** 色の太い線の上に白い芯。 */
function beam(g: G, pts: ReadonlyArray<readonly [number, number]>, w: number, c: string, a: number): void {
  line(g, pts, w * 2.6, c, a * 0.3); line(g, pts, w * 1.3, c, a * 0.8); line(g, pts, w * 0.55, WHITE, a);
}
function ring(g: G, x: number, y: number, r: number, w: number, c: string, a: number, flat = 1): void {
  if (a <= 0.01 || r <= 0) return;
  g.strokeStyle = `rgba(${c},${a})`;
  g.lineWidth = Math.max(0.5, w);
  g.beginPath();
  g.ellipse(x, y, r, r * flat, 0, 0, TAU);
  g.stroke();
}
function poly(g: G, pts: ReadonlyArray<readonly [number, number]>, c: string, a: number): void {
  if (a <= 0.01) return;
  g.fillStyle = `rgba(${c},${a})`;
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  g.fill();
}
/** とがった 4 本の光。 */
function twinkle(g: G, x: number, y: number, r: number, c: string, a: number): void {
  const k = r * 0.16;
  poly(g, [[x, y - r], [x + k, y - k], [x + r, y], [x + k, y + k], [x, y + r], [x - k, y + k], [x - r, y], [x - k, y - k]], c, a);
  glow(g, x, y, r * 1.2, c, a * 0.5);
}
/** 飛びちる粒。 */
function sparks({ g, t, b, c, rnd }: Pen, n: number, far: number, size: number, fall = 0): void {
  for (let i = 0; i < n; i++) {
    const a = rnd(i) * TAU, d = b.r * far * (0.35 + rnd(i, 1) * 0.65) * out(t), fade = clamp(1.15 - t - rnd(i, 2) * 0.3);
    const x = b.x + Math.cos(a) * d, y = b.y + Math.sin(a) * d + fall * b.r * t * t;
    glow(g, x, y, size * b.r * (0.7 + rnd(i, 3)) * (1 - t * 0.5), i % 3 ? c : WHITE, fade);
  }
}
/** 月の形の刃。 */
function blade({ g, b, c }: Pen, t: number, ang: number, size: number, dx = 0, dy = 0): void {
  const p = out(t * 3), a = env(t, 0.04, 0.45);
  if (a <= 0) return;
  g.save();
  g.translate(b.x + dx * b.r, b.y + dy * b.r);
  g.rotate(ang);
  const L = b.r * size;
  const from = -L + 2 * L * clamp(t * 1.5 - 0.5), to = -L + 2 * L * p;
  for (const [w, col, k] of [[0.5, c, 0.3], [0.3, c, 0.85], [0.13, WHITE, 1]] as const) {
    g.fillStyle = `rgba(${col},${a * k})`;
    g.beginPath();
    g.moveTo(from, 0);
    g.quadraticCurveTo((from + to) / 2, -b.r * (0.35 + w), to, 0);
    g.quadraticCurveTo((from + to) / 2, -b.r * (0.35 - w * 0.5), from, 0);
    g.fill();
  }
  g.restore();
}
function chevrons({ g, t, b, c, rnd }: Pen, dir: 1 | -1): void {
  glow(g, b.x, b.y, b.r * 1.3, c, env(t, 0.2, 0.5) * 0.45);
  for (let i = 0; i < 3; i++) {
    const p = clamp(t * 1.5 - i * 0.16), a = env(p, 0.25, 0.55), y = b.y + dir * b.r * (0.9 - p * 1.6), w = b.r * 0.55, h = b.r * 0.3 * dir;
    beam(g, [[b.x - w, y + h], [b.x, y], [b.x + w, y + h]], b.r * 0.1, c, a);
  }
  for (let i = 0; i < 12; i++) {
    const p = clamp(t * 1.3 - rnd(i, 2) * 0.3);
    glow(g, b.x + (rnd(i) - 0.5) * b.r * 2, b.y + dir * b.r * (1 - p * 2), b.r * 0.12, c, env(p, 0.2, 0.5));
  }
}
function motes({ g, t, b, rnd }: Pen, n: number, draw: (x: number, y: number, a: number, i: number) => void): void {
  for (let i = 0; i < n; i++) {
    const p = clamp(t * 1.45 - rnd(i, 2) * 0.45);
    draw(b.x + (rnd(i) - 0.5) * b.r * 2.1 + Math.sin(p * 6 + i) * b.r * 0.1, b.y + b.r * (0.95 - p * 2), env(p, 0.2, 0.55), i);
  }
  void g;
}
function magicCircle(g: G, x: number, y: number, r: number, spin: number, c: string, a: number, flat = 1): void {
  ring(g, x, y, r, r * 0.05, c, a, flat); ring(g, x, y, r * 0.78, r * 0.03, c, a * 0.8, flat);
  for (const o of [0, Math.PI / 3]) {
    const pts = [0, 1, 2, 3].map((i): [number, number] => { const q = spin + o + (i * TAU) / 3; return [x + Math.cos(q) * r * 0.78, y + Math.sin(q) * r * 0.78 * flat]; });
    line(g, pts, r * 0.035, c, a);
  }
}

const SHAPES: Record<FxShape, (p: Pen) => void> = {
  flame: (p) => {
    const { g, t, b, c, rnd, tier } = p, n = 26 + tier * 14;
    glow(g, b.x, b.y + b.r * 0.3, b.r * 1.7, c, env(t, 0.12, 0.45) * 0.55);
    for (let i = 0; i < n; i++) {
      const q = clamp(t * 1.5 - rnd(i, 2) * 0.5), a = env(q, 0.12, 0.35), side = (rnd(i) - 0.5) * 2;
      const x = b.x + side * b.r * (0.75 + 0.2 * tier) * (1 - q * 0.6) + Math.sin(q * 9 + i) * b.r * 0.1, y = b.y + b.r * (0.85 - q * (1.6 + rnd(i, 3) * 0.5));
      glow(g, x, y, b.r * (0.42 - q * 0.26) * (0.7 + rnd(i, 4) * 0.6), q < 0.25 ? '255,240,170' : q < 0.6 ? c : '220,50,20', a * 0.8);
    }
  },
  blast: (p) => {
    const { g, t, b, c, tier } = p, k = 1 + tier * 0.2;
    glow(g, b.x, b.y, b.r * 2.3 * k * out(t * 2), c, env(t, 0.1, 0.3) * 0.65);
    glow(g, b.x, b.y, b.r * 1.2 * k * out(t * 3), '255,245,200', env(t, 0.1, 0.12) * 0.7);
    ring(g, b.x, b.y, b.r * 2 * k * out(t * 1.4), b.r * 0.22 * (1 - t), c, 1 - t);
    ring(g, b.x, b.y, b.r * 1.4 * k * out(t * 1.4), b.r * 0.1 * (1 - t), WHITE, (1 - t) * 0.8);
    sparks(p, 30 + tier * 10, 2.1 * k, 0.2, 0.5);
  },
  splash: (p) => {
    const { g, t, b, c, rnd, tier } = p;
    for (let i = 0; i < 2 + tier; i++) ring(g, b.x, b.y + b.r * 0.75, b.r * (0.5 + i * 0.35) * out(t * 1.6), b.r * 0.08 * (1 - t), i % 2 ? WHITE : c, 1 - t, 0.3);
    for (let i = 0; i < 22 + tier * 12; i++) {
      const s = (rnd(i) - 0.5) * 2, v = 1.5 + rnd(i, 1) * (0.7 + tier * 0.4), q = clamp(t * 1.25 - rnd(i, 2) * 0.15);
      const x = b.x + s * b.r * 1.4 * q, y = b.y + b.r * (0.75 - v * q * 2.2 + 3 * q * q);
      line(g, [[x, y], [x - s * b.r * 0.08, y + b.r * (v * 0.2 - q * 0.5)]], b.r * 0.1, i % 3 ? c : WHITE, env(q, 0.05, 0.6));
    }
    glow(g, b.x, b.y, b.r * 1.5, c, env(t, 0.1, 0.3) * 0.5);
  },
  ice: (p) => {
    const { g, t, b, c, rnd, tier } = p, n = 5 + tier * 2, grow = out(t * 3), a = env(t, 0.05, 0.6);
    glow(g, b.x, b.y, b.r * 1.6, c, a * 0.4);
    for (let i = 0; i < n; i++) {
      const s = (i / (n - 1) - 0.5) * 2, x = b.x + s * b.r, base = b.y + b.r * 0.95, h = b.r * (1.9 - Math.abs(s) * 0.9) * (0.8 + rnd(i) * 0.3) * grow, w = b.r * 0.22, lean = s * b.r * 0.35;
      poly(g, [[x - w, base], [x + lean, base - h], [x + w, base]], c, a * 0.55);
      poly(g, [[x - w * 0.2, base], [x + lean, base - h], [x + w, base]], WHITE, a * 0.45);
    }
    motes(p, 10, (x, y, q) => twinkle(g, x, y, b.r * 0.16, WHITE, q));
  },
  rock: (p) => {
    const { g, t, b, c, rnd, tier } = p;
    g.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 4 + tier * 3; i++) {
      const q = clamp(t * 1.9 - rnd(i, 2) * 0.5), hit = 0.45, x = b.x + (rnd(i) - 0.5) * b.r * (1.6 + (q > hit ? (q - hit) * 1.6 : 0)), s = b.r * (0.16 + rnd(i, 3) * 0.16);
      const y = q < hit ? b.y - b.r * 2 * (1 - (q / hit) ** 2) : b.y - b.r * 1.4 * (q - hit) * (1 - q) * 4 + (q - hit) * b.r;
      const pts = [0, 1, 2, 3, 4, 5].map((k): [number, number] => { const z = (k * TAU) / 6 + q * 5 + i; return [x + Math.cos(z) * s * (0.75 + rnd(i, k + 5) * 0.4), y + Math.sin(z) * s]; });
      poly(g, pts, c, env(q, 0.05, 0.7)); poly(g, pts.slice(0, 4), '110,76,44', env(q, 0.05, 0.7) * 0.7);
    }
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 8; i++) glow(g, b.x + (rnd(i, 8) - 0.5) * b.r * 2.4, b.y + b.r * 0.8, b.r * 0.6 * out(t), c, env(t, 0.3, 0.4) * 0.28);
  },
  quake: (p) => {
    const { g, t, b, c, rnd } = p, a = env(t, 0.05, 0.6), L = out(t * 2.5);
    for (let k = 0; k < 6; k++) {
      const s = k - 2.5, pts: Array<[number, number]> = [[b.x, b.y + b.r * 0.9]];
      for (let i = 1; i <= 6; i++) pts.push([b.x + (s * b.r * 0.9 * i * L) / 6 + (rnd(k * 9 + i) - 0.5) * b.r * 0.3, b.y + b.r * (0.9 - 0.06 * i * Math.sign(s) * (k % 2 ? 1 : -1) * L) + (rnd(k * 9 + i, 1) - 0.5) * b.r * 0.2]);
      beam(g, pts, b.r * 0.08, '255,150,60', a);
    }
    for (let i = 0; i < 9; i++) { const x = b.x + (i / 8 - 0.5) * b.r * 3.4, h = b.r * (0.7 + rnd(i, 4) * 1.3) * Math.sin(clamp(t * 1.5 - rnd(i, 3) * 0.3) * Math.PI); poly(g, [[x - b.r * 0.2, b.y + b.r], [x + (rnd(i, 5) - 0.5) * b.r * 0.3, b.y + b.r - h], [x + b.r * 0.2, b.y + b.r]], c, 0.8 * clamp((1 - t) * 3)); }
    SHAPES.rock(p);
  },
  gale: (p) => {
    const { g, t, b, c, rnd, tier } = p;
    for (let i = 0; i < 5 + tier * 3; i++) {
      const q = clamp(t * 1.5 - i * 0.045), y = b.y + b.r * (0.95 - (i / (4 + tier * 3)) * 1.9), rr = b.r * (0.5 + (i / (4 + tier * 3)) * 0.75), s = q * 11 + i * 0.9, a = env(q, 0.15, 0.55);
      for (const [w, col, k] of [[0.16, c, 0.35], [0.06, c, 1], [0.025, WHITE, 1]] as const) {
        g.strokeStyle = `rgba(${col},${a * k})`; g.lineWidth = b.r * w; g.beginPath(); g.ellipse(b.x, y, rr, rr * 0.28, 0, s, s + 2.6); g.stroke();
      }
    }
    for (let i = 0; i < 2 + tier; i++) blade(p, clamp(t * 1.5 - i * 0.16), (rnd(i) - 0.5) * 2.4 + (i % 2 ? Math.PI : 0), 1.15, 0, (rnd(i, 1) - 0.5) * 0.7);
  },
  stars: (p) => {
    const { g, t, b, c, rnd, tier } = p;
    glow(g, b.x, b.y, b.r * 1.7 * out(t * 2), c, env(t, 0.1, 0.35) * 0.6);
    for (let i = 0; i < 9 + tier * 5; i++) { const q = clamp(t * 1.4 - rnd(i, 2) * 0.4), a = rnd(i) * TAU + q * 1.5, d = b.r * 1.3 * out(q); twinkle(g, b.x + Math.cos(a) * d * rnd(i, 1), b.y + Math.sin(a) * d * rnd(i, 1), b.r * (0.15 + rnd(i, 3) * 0.25), i % 2 ? c : WHITE, env(q, 0.2, 0.5)); }
  },
  starfall: (p) => {
    const { g, t, b, c, rnd } = p;
    for (let i = 0; i < 20; i++) {
      const q = clamp(t * 2 - rnd(i, 2)), x = b.x + (rnd(i) - 0.5) * b.r * 3, y = b.y + b.r * (0.8 - rnd(i, 1) * 1.3), d = (1 - q) * b.r * 3;
      if (q <= 0) continue;
      if (q < 1) beam(g, [[x + d * 0.5 + b.r * 0.35, y - d - b.r * 0.7], [x + d * 0.5, y - d]], b.r * 0.06, c, clamp(q * 5));
      const h = clamp(t * 2 - rnd(i, 2) - 0.95) * 1.6; if (h > 0 && h < 1) twinkle(g, x, y, b.r * 0.6 * out(h), i % 2 ? c : WHITE, 1 - h);
    }
    glow(g, b.x, b.y, b.r * 2.4, c, env(t, 0.4, 0.6) * 0.65);
  },
  meteor: (p) => { SHAPES.blast(p); SHAPES.rock(p); },
  bolt: (p) => {
    const { g, t, b, c, rnd, tier } = p;
    for (let k = 0; k < 1 + tier; k++) {
      const q = clamp(t * 1.7 - k * 0.25), a = env(q, 0.04, 0.2), x0 = b.x + (rnd(k) - 0.5) * b.r, pts: Array<[number, number]> = [];
      for (let i = 0; i <= 9; i++) pts.push([b.x + (x0 - b.x) * (1 - i / 9) + (i % 9 ? (rnd(k * 11 + i, 3) - 0.5) * b.r * 0.75 : 0), b.y - b.r * 2.6 + (i / 9) * b.r * 3.3]);
      beam(g, pts, b.r * 0.1, c, a);
      line(g, pts.slice(4, 6).concat([[b.x + (rnd(k, 7) - 0.5) * b.r * 2.6, b.y]]), b.r * 0.05, c, a);
      glow(g, b.x, b.y + b.r * 0.6, b.r * 1.5, c, a * 0.7);
    }
    sparks(p, 12, 1.5, 0.1);
  },
  rune: (p) => {
    const { g, t, b, c, tier } = p, a = env(t, 0.12, 0.5);
    magicCircle(g, b.x, b.y, b.r * (0.5 + 0.7 * out(t * 1.8)), t * 4, c, a);
    glow(g, b.x, b.y, b.r * 1.3, c, a * 0.5);
    sparks(p, 12 + tier * 6, 1.6, 0.13);
  },
  paint: (p) => {
    const { g, t, b, rnd, tier } = p, cols = ['255,90,120', '255,205,70', '90,210,255', '150,110,255', '110,235,140'];
    g.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 9 + tier * 5; i++) {
      const q = clamp(t * 1.5 - rnd(i, 2) * 0.4), col = cols[i % cols.length]!, x = b.x + (rnd(i) - 0.5) * b.r * 2.3, y = b.y + (rnd(i, 1) - 0.5) * b.r * 2, s = b.r * (0.14 + rnd(i, 3) * 0.24) * out(q * 4), a = env(q, 0.05, 0.6) * 0.9;
      if (a <= 0.01) continue;
      g.fillStyle = `rgba(${col},${a})`; g.beginPath(); g.arc(x, y, s, 0, TAU);
      for (let k = 0; k < 6; k++) { const z = rnd(i, k + 9) * TAU, d = s * (1.3 + rnd(i, k + 20) * 0.9); g.moveTo(x + Math.cos(z) * d + s * 0.2, y + Math.sin(z) * d); g.arc(x + Math.cos(z) * d, y + Math.sin(z) * d, s * 0.22, 0, TAU); }
      g.rect(x - s * 0.13, y, s * 0.26, s * (1 + q * 2)); g.fill();
    }
    g.globalCompositeOperation = 'lighter';
    if (tier > 1) blade(p, t, -0.7, 1.5);
  },
  arrow: (p) => {
    const { g, t, b, c } = p;
    for (let k = 0; k < 3; k++) { const q = clamp(t * 2 - k * 0.2), d = b.r * 2.4 * (1 - out(q * 1.6)), y = b.y + (k - 1) * b.r * 0.4, a = env(q, 0.05, 0.6); beam(g, [[b.x - d - b.r * 0.9, y + b.r * 0.25 + d * 0.25], [b.x - d, y + d * 0.25]], b.r * 0.06, c, a); if (q > 0.55) twinkle(g, b.x, y, b.r * 0.45, c, a); }
  },
  slash: (p) => {
    const { tier, t, b, g, c } = p;
    glow(g, b.x, b.y, b.r * (1 + tier * 0.35), c, env(t, 0.08, 0.2) * 0.3);
    blade(p, t, -0.75, 1.1 + tier * 0.22);
    if (tier > 1) blade(p, clamp(t * 1.15 - 0.12), 2.5, 1 + tier * 0.15);
    sparks(p, 6 + tier * 8, 1 + tier * 0.35, 0.1, 0.4);
  },
  cross: (p) => {
    const { t, b, g, c, tier } = p;
    blade(p, clamp(t * 1.5), -0.8, 1.3 + tier * 0.15); blade(p, clamp(t * 1.5 - 0.2), Math.PI + 0.8, 1.3 + tier * 0.15);
    const q = clamp(t * 1.5 - 0.45);
    ring(g, b.x, b.y, b.r * 1.9 * out(q * 1.5), b.r * 0.14 * (1 - q), c, q > 0 ? 1 - q : 0); glow(g, b.x, b.y, b.r * 1.8, c, env(q, 0.08, 0.25) * 0.7);
    sparks({ ...p, t: q }, q > 0 ? 24 : 0, 1.9, 0.14, 0.4);
  },
  thrust: (p) => {
    const { g, t, b, c, rnd, tier } = p, n = tier > 1 ? 1 : 3;
    for (let k = 0; k < n; k++) { const q = clamp(t * 1.9 - k * 0.2), a = env(q, 0.05, 0.3), e = out(q * 3), dy = (rnd(k) - 0.5) * b.r * (n - 1) * 0.45, L = b.r * 2; beam(g, [[b.x - L, b.y + b.r * 0.9 + dy], [b.x - L + L * 1.5 * e, b.y + b.r * (0.9 - 1.3 * e) + dy]], b.r * 0.1 * tier, c, a); if (q > 0.15) twinkle(g, b.x, b.y + dy, b.r * 0.55 * tier, c, a); }
    sparks(p, 10, 1.3, 0.1);
  },
  bash: (p) => {
    const { g, t, b, c, rnd, tier } = p, q = out(t * 2.6), a = clamp(1.2 - t * 1.6), n = 12, pts: Array<[number, number]> = [];
    for (let i = 0; i < n * 2; i++) { const z = (i * Math.PI) / n, d = b.r * (i % 2 ? 0.45 : 0.95 + rnd(i) * 0.45) * q * (0.7 + tier * 0.2); pts.push([b.x + Math.cos(z) * d, b.y + Math.sin(z) * d]); }
    poly(g, pts, c, a * 0.75); poly(g, pts.map(([x, y]) => [b.x + (x - b.x) * 0.55, b.y + (y - b.y) * 0.55] as const), WHITE, a * 0.85);
    ring(g, b.x, b.y, b.r * (0.9 + tier * 0.35) * out(t * 1.5), b.r * 0.12 * (1 - t), c, 1 - t); sparks(p, 8 + tier * 5, 1.5, 0.12, 0.5);
  },
  claw: (p) => {
    const { t, tier, g, b, c } = p;
    for (let k = 0; k < 3; k++) blade(p, clamp(t * 1.3 - k * 0.05), 1.15, 0.85 + tier * 0.15, (k - 1) * 0.5, 0);
    glow(g, b.x, b.y, b.r * 1.5, c, env(t, 0.1, 0.3) * 0.45); sparks(p, 6 + tier * 5, 1.4, 0.13, 0.7);
  },
  light: (p) => {
    const { g, t, b, c, tier } = p, a = env(t, 0.1, 0.5), w = b.r * (0.5 + tier * 0.12) * (1 - Math.abs(t - 0.4));
    const grad = g.createLinearGradient(b.x - w, 0, b.x + w, 0);
    grad.addColorStop(0, `rgba(${c},0)`); grad.addColorStop(0.5, `rgba(255,255,255,${a * 0.9})`); grad.addColorStop(1, `rgba(${c},0)`);
    g.fillStyle = grad; g.fillRect(b.x - w, b.y - b.r * 3, w * 2, b.r * 3.9);
    ring(g, b.x, b.y + b.r * 0.9, b.r * 1.4 * out(t * 1.6), b.r * 0.08, c, a, 0.3); motes(p, 16, (x, y, q) => twinkle(g, x, y, b.r * 0.2, c, q));
  },
  heal: (p) => {
    const { g, t, b, c, tier } = p;
    glow(g, b.x, b.y, b.r * 1.6, c, env(t, 0.2, 0.5) * 0.5); ring(g, b.x, b.y + b.r * 0.6, b.r * 1.2 * out(t * 1.5), b.r * 0.07, c, 1 - t, 0.35);
    motes(p, 10 + tier * 6, (x, y, a, i) => { if (i % 3) { twinkle(g, x, y, b.r * 0.22, c, a); return; } const s = b.r * 0.17; g.fillStyle = `rgba(210,255,220,${a})`; g.fillRect(x - s * 0.35, y - s, s * 0.7, s * 2); g.fillRect(x - s, y - s * 0.35, s * 2, s * 0.7); });
  },
  revive: (p) => { SHAPES.light(p); SHAPES.heal(p); },
  mana: (p) => { const { g, t, b, c } = p; glow(g, b.x, b.y, b.r * 1.4, c, env(t, 0.2, 0.5) * 0.5); motes(p, 14, (x, y, a) => { glow(g, x, y, b.r * 0.2, c, a); glow(g, x, y, b.r * 0.08, WHITE, a); }); },
  cleanse: (p) => { const { g, t, b, c } = p; for (let i = 0; i < 3; i++) { const q = clamp(t * 1.5 - i * 0.2); ring(g, b.x, b.y, b.r * 1.5 * out(q), b.r * 0.08, i % 2 ? WHITE : c, env(q, 0.05, 0.2)); } motes(p, 12, (x, y, a) => twinkle(g, x, y, b.r * 0.2, WHITE, a)); },
  shatter: (p) => {
    const { g, t, b, c, rnd } = p, q = clamp((t - 0.22) / 0.78);
    if (q <= 0) { ring(g, b.x, b.y, b.r, b.r * 0.1, c, t * 4); glow(g, b.x, b.y, b.r, c, t * 2); return; }
    for (let i = 0; i < 18; i++) { const z = (i / 18) * TAU, d = b.r * (1 + (0.4 + rnd(i) * 0.9) * out(q)), s = b.r * (0.13 + rnd(i, 1) * 0.15), x = b.x + Math.cos(z) * d, y = b.y + Math.sin(z) * d + q * q * b.r * 0.6, r = z + q * 4; poly(g, [0, 2.2, 4].map((k) => [x + Math.cos(r + k) * s, y + Math.sin(r + k) * s] as const), i % 3 ? c : WHITE, 1 - q); }
  },
  up: (p) => chevrons(p, 1),
  down: (p) => chevrons(p, -1),
  shield: (p) => {
    const { g, t, b, c, tier } = p, a = env(t, 0.15, 0.5), r = b.r * (1.25 - 0.25 * out(t * 3)) * (0.9 + tier * 0.1), hex = (k: number) => Array.from({ length: 7 }, (_, i): [number, number] => { const z = (i * TAU) / 6 - Math.PI / 2; return [b.x + Math.cos(z) * r * k, b.y + Math.sin(z) * r * k]; });
    poly(g, hex(1), c, a * 0.22); beam(g, hex(1), b.r * 0.06, c, a); line(g, hex(0.72), b.r * 0.04, c, a * 0.7);
    const sx = b.x + (t * 2.4 - 1.2) * r; g.save(); g.beginPath(); hex(1).forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.clip(); poly(g, [[sx - r * 0.25, b.y + r], [sx + r * 0.15, b.y - r], [sx + r * 0.45, b.y - r], [sx + r * 0.05, b.y + r]], WHITE, a * 0.45); g.restore();
  },
  poison: (p) => { const { g, t, b, c } = p; glow(g, b.x, b.y, b.r * 1.5, c, env(t, 0.2, 0.5) * 0.55); motes(p, 16, (x, y, a, i) => { const r = b.r * (0.08 + (i % 4) * 0.04); ring(g, x, y, r, b.r * 0.035, c, a); glow(g, x, y, r * 1.4, '120,230,90', a * 0.6); }); },
  sleep: (p) => { const { g, b, c, t } = p; glow(g, b.x, b.y, b.r * 1.4, c, env(t, 0.2, 0.5) * 0.35); for (let i = 0; i < 3; i++) { const q = clamp(t * 1.4 - i * 0.2), s = b.r * (0.16 + i * 0.07), x = b.x + b.r * (0.1 + i * 0.35) + Math.sin(q * 5) * b.r * 0.1, y = b.y - b.r * (i * 0.35 + q * 0.5) + b.r * 0.3; beam(g, [[x - s, y - s], [x + s, y - s], [x - s, y + s], [x + s, y + s]], b.r * 0.05, c, env(q, 0.2, 0.6)); } },
  shock: (p) => { const { g, t, b, c, rnd } = p, a = env(t, 0.08, 0.5); for (let k = 0; k < 5; k++) { const z = (k * TAU) / 5 + Math.floor(t * 6) * 0.5, pts: Array<[number, number]> = []; for (let i = 0; i <= 5; i++) { const d = b.r * (0.5 + i * 0.17); pts.push([b.x + Math.cos(z + (i % 2 ? 0.22 : -0.12)) * d, b.y + Math.sin(z + (i % 2 ? 0.22 : -0.12) + rnd(k) * 0.1) * d]); } beam(g, pts, b.r * 0.05, c, a); } },
  bind: (p) => { const { g, t, b, c } = p, a = env(t, 0.08, 0.6), q = out(t * 2.2); for (let k = -1; k <= 1; k++) { const y = b.y + k * b.r * 0.42, r = b.r * (2 - 1.05 * q); g.save(); g.setLineDash([b.r * 0.2, b.r * 0.1]); ring(g, b.x, y, r, b.r * 0.12, c, a, 0.25); g.restore(); ring(g, b.x, y, r, b.r * 0.04, WHITE, a * 0.8, 0.25); } },
  smoke: (p) => { const { g, t, b, c, rnd } = p; g.globalCompositeOperation = 'source-over'; for (let i = 0; i < 18; i++) { const q = clamp(t * 1.2 - rnd(i, 2) * 0.2), z = rnd(i) * TAU; glow(g, b.x + Math.cos(z) * b.r * 1.2 * out(q) * rnd(i, 1), b.y + Math.sin(z) * b.r * 0.8 * out(q) - q * b.r * 0.4, b.r * (0.35 + q * 0.5), c, env(q, 0.15, 0.4) * 0.55); } g.globalCompositeOperation = 'lighter'; },
  doom: (p) => {
    const { g, t, b, c, tier } = p, a = env(t, 0.12, 0.55), r = b.r * (1 + tier * 0.15);
    g.globalCompositeOperation = 'source-over'; glow(g, b.x, b.y, r * 1.5, '20,0,35', a * 0.9); g.globalCompositeOperation = 'lighter';
    magicCircle(g, b.x, b.y, r, -t * 2, c, a); for (const [len, z] of [[0.7, t * TAU], [0.45, t * 1.2]] as const) beam(g, [[b.x, b.y], [b.x + Math.sin(z) * r * len, b.y - Math.cos(z) * r * len]], b.r * 0.06, c, a);
    if (tier > 1) for (let i = 0; i < 12; i++) { const z = (i * TAU) / 12 + t * 2, d = r * 1.9 * (1 - out(t)); glow(g, b.x + Math.cos(z) * d, b.y + Math.sin(z) * d, b.r * 0.35, c, a); }
  },
  seal: (p) => { const { g, t, b, c } = p, a = env(t, 0.1, 0.6), r = b.r * (1.7 - 0.7 * out(t * 2.5)); magicCircle(g, b.x, b.y, r, t, c, a); beam(g, [[b.x - r * 0.55, b.y - r * 0.55], [b.x + r * 0.55, b.y + r * 0.55]], b.r * 0.1, c, a); beam(g, [[b.x + r * 0.55, b.y - r * 0.55], [b.x - r * 0.55, b.y + r * 0.55]], b.r * 0.1, c, a); },
  notes: (p) => {
    const { g, t, b, c, tier } = p; glow(g, b.x, b.y, b.r * 1.5, c, env(t, 0.15, 0.4) * 0.4);
    for (let i = 0; i < 2; i++) ring(g, b.x, b.y, b.r * 1.5 * out(t * 1.4 - i * 0.2), b.r * 0.05, c, clamp(1 - t));
    motes(p, 6 + tier * 4, (x, y, a, i) => { const s = b.r * 0.13, col = i % 2 ? c : WHITE; g.fillStyle = `rgba(${col},${a})`; g.beginPath(); g.ellipse(x, y, s * 1.2, s * 0.85, -0.4, 0, TAU); g.fill(); line(g, [[x + s, y], [x + s, y - s * 4], [x + s * 2.4, y - s * 3]], s * 0.4, col, a); });
  },
  drain: (p) => { const { g, t, b, c } = p; glow(g, b.x, b.y, b.r * 1.5 * (1 - t * 0.6), c, env(t, 0.1, 0.4) * 0.7); for (let i = 0; i < 4; i++) { const q = clamp(t * 1.5 - i * 0.12); ring(g, b.x, b.y, b.r * 1.5 * (1 - out(q)), b.r * 0.08, c, env(q, 0.1, 0.5)); } },
};

function rowBand(g: G, t: number, row: NonNullable<FxBox['row']>, c: string): void {
  const a = env(t, 0.12, 0.35) * 0.5;
  const grad = g.createLinearGradient(row.x, 0, row.x + row.w, 0);
  grad.addColorStop(0, `rgba(${c},${a})`); grad.addColorStop(0.55, `rgba(${c},${a * 0.5})`); grad.addColorStop(1, `rgba(${c},0)`);
  g.fillStyle = grad;
  g.fillRect(row.x, row.y, row.w, row.h);
}

/** 当たるコマ。 */
export function drawHit(g: G, t: number, box: FxBox, look: FxLook, seed: number, area: { w: number; h: number }): void {
  g.save();
  g.globalCompositeOperation = 'lighter';
  g.lineCap = 'round'; g.lineJoin = 'round';
  if (look.tier === 3) { g.fillStyle = `rgba(${look.color},${env(t, 0.06, 0.08) * 0.13})`; g.fillRect(0, 0, area.w, area.h); }
  if (box.row) rowBand(g, t, box.row, look.color);
  SHAPES[look.shape]({ g, t, b: box, c: look.color, tier: look.tier, rnd: random(seed) });
  g.restore();
}

/** 技を出すコマ。使う人に力が集まり、呪文はねらう相手へ飛ぶ。大技は相手の足もとに陣が開き、隕石は上から落ちてくる。 */
export function drawCast(g: G, t: number, from: FxBox | undefined, to: FxBox, look: FxLook, flies: boolean, seed: number, area: { w: number; h: number }): void {
  const rnd = random(seed), c = look.color;
  g.save();
  g.lineCap = 'round'; g.lineJoin = 'round';
  if (look.tier === 3) { g.fillStyle = `rgba(0,0,10,${env(t, 0.3, 0.8) * 0.45})`; g.fillRect(0, 0, area.w, area.h); }
  g.globalCompositeOperation = 'lighter';
  if (from) {
    if (from.row) rowBand(g, t, from.row, c);
    for (let i = 0; i < 12; i++) { const z = rnd(i) * TAU, d = from.r * 1.7 * (1 - out(t * 1.6)); glow(g, from.x + Math.cos(z) * d, from.y + Math.sin(z) * d, from.r * 0.2, c, env(t, 0.2, 0.4)); }
    ring(g, from.x, from.y, from.r * (1.4 - out(t * 1.5)), from.r * 0.07, c, env(t, 0.15, 0.4));
  }
  if (look.shape === 'meteor') {
    const q = t * t, x = to.x + to.r * 2.4 * (1 - q), y = to.y - to.r * 3.6 * (1 - q);
    for (let i = 9; i >= 0; i--) glow(g, x + i * to.r * 0.2, y - i * to.r * 0.3, to.r * (0.9 - i * 0.06), i < 2 ? '255,235,170' : c, (1 - i / 11) * clamp(t * 4) * 0.75);
  } else if (look.tier === 3) {
    magicCircle(g, to.x, to.y + to.r * 0.85, to.r * 1.6 * out(t * 1.8), t * 3, c, env(t, 0.2, 0.75), 0.32);
    for (let i = 0; i < 14; i++) { const q = clamp(t * 1.5 - rnd(i, 2) * 0.4); glow(g, to.x + (rnd(i) - 0.5) * to.r * 2.8, to.y + to.r * (0.9 - q * 1.6), to.r * 0.14, c, env(q, 0.2, 0.6)); }
  }
  if (from && flies && look.shape !== 'meteor') {
    const q = clamp((t - 0.25) / 0.7);
    if (q > 0 && q < 1) for (let i = 0; i < 8; i++) { const k = Math.max(0, q * q - i * 0.035), arc = Math.sin(k * Math.PI) * 26; glow(g, from.x + (to.x - from.x) * k + arc, from.y + (to.y - from.y) * k, 15 - i * 1.3, i ? c : WHITE, 1 - i / 8); }
  }
  g.restore();
}

export const CAST_MS = 460;
export const hitMs = (look: FxLook): number => 560 + look.tier * 180;
