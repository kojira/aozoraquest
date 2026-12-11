/**
 * **いまの けしき** (D-WORLD-POST-001)。ワールドのマップ `<svg>` を WebP 1024² にする。
 *
 * 写すのはマップの SVG だけ (タイル・NPC・置きもの)。HUD・会話・アバター画像は DOM なので写らない
 * (ほかのプレイヤーの handle や DID はマップに出ないので入らない)。代わりに自分の印を SVG に描き足す。
 * 外部の画像 (NPC の絵など `<image href>`) は SVG→Image の読み込みでは描かれないことがあるが、投稿は止めない。
 */
import { HALF, TILE, VIEW } from './world-view';

export const WORLD_SHOT_SIZE = 1024;
/** Bluesky の uploadBlob の上限 (約 1MB) より下。超えたら画質を下げて作り直す。 */
const MAX_SHOT_BYTES = 950_000;
const QUALITIES = [0.85, 0.7, 0.55];

/** 自分の印 (アバター画像の代わりに、マップの中央のマスに描く)。 */
function heroMarker(doc: Document): SVGGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const g = doc.createElementNS(ns, 'g');
  g.setAttribute('data-shot-hero', '');
  const cx = HALF * TILE + TILE / 2;
  const cy = HALF * TILE + TILE / 2;
  const body = doc.createElementNS(ns, 'circle');
  body.setAttribute('cx', String(cx));
  body.setAttribute('cy', String(cy - 2));
  body.setAttribute('r', String(TILE * 0.34));
  body.setAttribute('fill', '#5b8dd6');
  body.setAttribute('stroke', '#fff');
  body.setAttribute('stroke-width', '2');
  g.appendChild(body);
  return g;
}

/** マップの SVG を、写真にする形 (幅・高さ・名前空間つき・自分の印つき) の文字列にする。 */
export function worldShotSvgText(svg: SVGSVGElement): string {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
  clone.setAttribute('width', String(VIEW * TILE));
  clone.setAttribute('height', String(VIEW * TILE));
  clone.removeAttribute('style');
  clone.appendChild(heroMarker(svg.ownerDocument));
  return new XMLSerializer().serializeToString(clone);
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('けしきを読みこめなかった'));
    img.src = url;
  });
}

function encode(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
}

/** マップの SVG → WebP (1024²・ドット絵のまま)。canvas が WebP を作れない端末 (iOS Safari) は PNG/JPEG に倒れる。 */
export async function captureWorldShot(svg: SVGSVGElement): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([worldShotSvgText(svg)], { type: 'image/svg+xml' }));
  try {
    const img = await loadImage(url);
    const canvas = document.createElement('canvas');
    canvas.width = WORLD_SHOT_SIZE;
    canvas.height = WORLD_SHOT_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('けしきを描けなかった');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0, WORLD_SHOT_SIZE, WORLD_SHOT_SIZE);
    for (const q of QUALITIES) {
      const blob = await encode(canvas, q);
      if (!blob) break;
      if (blob.size <= MAX_SHOT_BYTES) return blob;
    }
    // WebP が作れない / 大きすぎる: JPEG で作り直す。
    const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8));
    if (!jpeg || jpeg.size > MAX_SHOT_BYTES) throw new Error('けしきが大きすぎた');
    return jpeg;
  } finally {
    URL.revokeObjectURL(url);
  }
}
