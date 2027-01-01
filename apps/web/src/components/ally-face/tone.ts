/** 絵の線の色 (モンスターの絵と同じ)。 */
export const INK = '#1b2530';

/** 影 (f < 1) と ハイライト (f > 1) の色。色は #rrggbb だけ。 */
export function tone(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(f <= 1 ? v * f : v + (255 - v) * (f - 1)));
  return `#${ch.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
