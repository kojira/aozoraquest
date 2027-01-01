import type { ReactNode } from 'react';
import type { HeroClass } from '@aozoraquest/core';
import { INK, tone } from './tone';

/**
 * ジョブの服・頭の装備・持ち物 (全ジョブ + 見習い)。線の色・太さ・つなぎ目は親の <g> から受けつぐ。
 * 持ち物は丸い枠 (中心 50,46・半径 62) の中におさめ、顔 (x 26〜74、y 20〜77) にかぶせない。
 */
export interface JobWear {
  /** 服の色 (小さい絵はこの色だけで描く)。 */
  cloth: string;
  /** えり・かざり。 */
  trim: string;
  /** 服の上に描くもの。 */
  detail: ReactNode;
  /** 頭の装備。髪の上に描く。 */
  head?: ReactNode;
  /** 頭のてっぺんまでかくす帽子か (立った毛・高い結び目を描かない)。 */
  hat?: boolean;
  /** 後ろ髪までつつむ頭巾か (短い髪として描く)。 */
  hood?: boolean;
  /** 手前の持ち物。 */
  item?: ReactNode;
  /** 持ち物が絵の左側か (三つ編みを反対の肩へたらす)。 */
  itemOnLeft?: boolean;
}

const GOLD = '#f2c14e';
const STEEL = '#c3d0de';
const WOOD = '#9a6236';
const RED = '#d9483f';

const line = (d: string, w = 2, stroke = INK): ReactNode => <path d={d} fill="none" stroke={stroke} strokeWidth={w} />;
/** 前あわせの V のえり。 */
const collar = (fill: string): ReactNode => <path d="M35 80 L50 99 L65 80 L72 83 L50 110 L28 83Z" fill={fill} />;
const shoulders = (fill: string): ReactNode => (
  <>
    <path d="M4 100 C3 86 14 79 30 82 C34 90 31 99 26 104Z" fill={fill} />
    <path d="M96 100 C97 86 86 79 70 82 C66 90 69 99 74 104Z" fill={fill} />
    {line('M9 95 C9 89 15 85.5 22 86 M78 86 C85 86 91 89 91 95', 2.4, tone(fill, 1.6))}
  </>
);
/** ひたいの帯 (頭にそった弧)。 */
const band = (fill: string, w = 7): ReactNode => <path d={`M21 ${39 - w} Q50 ${27 - w} 79 ${39 - w} L79 39 Q50 27 21 39Z`} fill={fill} />;
const gem = (fill: string, y = 32, r = 4.6): ReactNode => (
  <><path d={`M50 ${y - r - 1} L${50 + r} ${y} L50 ${y + r + 1} L${50 - r} ${y}Z`} fill={fill} strokeWidth={2.2} /><path d={`M48.6 ${y - 1.4} L50 ${y - 3}`} stroke="#fff" strokeWidth={1.4} /></>
);
const star = (cx: number, cy: number, r: number, fill: string): ReactNode => (
  <path d={`M${Array.from({ length: 10 }, (_, i) => { const a = (Math.PI * i) / 5 - Math.PI / 2, q = i % 2 ? r * 0.46 : r; return `${(cx + q * Math.cos(a)).toFixed(1)} ${(cy + q * Math.sin(a)).toFixed(1)}`; }).join(' L')}Z`} fill={fill} strokeWidth={2} />
);
const shield = (fill: string, mark: string): ReactNode => (
  <g transform="translate(78 84) scale(0.82)">
    <path d="M0 -19 C6 -15 11 -14 17 -14 C18 4 13 14 0 21 C-13 14 -18 4 -17 -14 C-11 -14 -6 -15 0 -19Z" fill={fill} />
    <path d="M0 -12.5 C4 -10 7 -9 11 -8.6 C11 3 8 9 0 14 C-8 9 -11 3 -11 -8.6 C-7 -9 -4 -10 0 -12.5Z" fill={mark} strokeWidth={1.8} />
    <path d="M0 -8 V9 M-6.5 -2 H6.5" stroke={fill} strokeWidth={3.4} />
  </g>
);
const sword = (
  <g transform="translate(83 91) rotate(12)">
    <path d="M-5 -5 L-5 -34 L0 -42 L5 -34 L5 -5Z" fill={STEEL} />
    {line('M0 -33 V-8', 1.8, '#fff')}
    <path d="M-2.6 0 H2.6 V13 H-2.6Z" fill={WOOD} />
    <path d="M-10 -5 H10 V0.5 H-10Z" fill={GOLD} />
  </g>
);

export const JOB_WEAR: Record<HeroClass, JobWear> = {
  novice: {
    cloth: '#b9a583', trim: '#f1e6cf',
    detail: <>{collar('#f1e6cf')}{line('M20 88 L64 112', 5, INK)}{line('M20 88 L64 112', 2.2, WOOD)}</>,
  },
  sage: {
    cloth: '#6c56c9', trim: GOLD, itemOnLeft: true,
    detail: <><path d="M33 79 L26 86 L34 112 L45 112 L42 92Z M67 79 L74 86 L66 112 L55 112 L58 92Z" fill={GOLD} /><path d="M40 80 L50 92 L60 80 L60 76 L40 76Z" fill="#f4f0ff" /></>,
    head: <>{band(GOLD, 5)}{gem('#55c8f0', 30, 5.4)}</>,
    item: (
      <g transform="translate(23 85) rotate(-10) scale(0.82)">
        <path d="M-15 -13 L13 -13 L13 13 L-15 13Z" fill="#8a3f74" />
        <path d="M-11 -13 L-11 13" stroke={GOLD} strokeWidth={2.6} />
        {star(2, 0, 6.5, GOLD)}
      </g>
    ),
  },
  mage: {
    cloth: '#3f4f9e', trim: '#c9a6ff', hat: true, itemOnLeft: true,
    detail: <><path d="M32 80 L50 104 L68 80 L74 84 L50 112 L26 84Z" fill="#c9a6ff" /></>,
    head: (
      <>
        <path d="M24 31 C31 20 35 5 45 -5 C54 -9 66 -8 72 -1 C65 -2 62 1 63 5 C67 15 71 24 76 31Z" fill="#3a478f" />
        <path d="M26.5 27 Q50 19 73.5 27 L76 33 Q50 26 24 33Z" fill="#c9a6ff" />
        <path d="M6 37 C18 27 34 27 50 27 C66 27 82 27 94 37 C80 42 66 37 50 37 C34 37 20 42 6 37Z" fill="#3a478f" />
        {line('M38 15 C41 8 44 3 49 0', 2.6, '#7f8fdc')}
        <path d="M55 7 A6.4 6.4 0 1 0 59 17 A7 7 0 0 1 55 7Z" fill={GOLD} strokeWidth={1.8} />
      </>
    ),
    item: <><path d="M14 112 L14.6 78 L19 78 L19 112Z" fill={WOOD} /><circle cx={16.6} cy={71} r={8} fill="#8fe3ff" />{line('M12.8 70 Q14 66.4 17 66', 2.2, '#fff')}</>,
  },
  shogun: {
    cloth: '#c93a34', trim: GOLD, hat: true,
    detail: <>{shoulders('#a92d2e')}<path d="M32 82 L68 82 L70 112 L30 112Z" fill="#3b4150" />{line('M32 92 H68 M31 101 H69', 2.2, RED)}</>,
    head: (
      <>
        <path d="M17 38 L9 58 L21 62 L27 44Z M83 38 L91 58 L79 62 L73 44Z" fill="#a92d2e" />
        <path d="M18 39 C17 17 31 5 50 5 C69 5 83 17 82 39 Q50 27 18 39Z" fill="#3b4150" />
        {line('M38 9 C34 16 33 24 33 32 M62 9 C66 16 67 24 67 32', 1.8)}
        {line('M25 24 C27 17 31 13 35 11', 2.4, '#7f8aa0')}
        <path d="M46 24 C34 20 27 8 27 -4 C34 8 41 13 50 14 C59 13 66 8 73 -4 C73 8 66 20 54 24 L50 29Z" fill={GOLD} />
        <path d="M14 41 Q50 25 86 41 L84 46 Q50 33 16 46Z" fill={RED} />
      </>
    ),
  },
  bard: {
    cloth: '#2fa37a', trim: '#f6e7b8', hat: true, itemOnLeft: true,
    detail: <><path d="M28 82 Q50 100 72 82 L76 90 Q50 110 24 90Z" fill="#f6e7b8" /><circle cx={50} cy={98} r={3.6} fill={RED} strokeWidth={2} /></>,
    head: (
      <>
        <path d="M70 27 C72 12 80 3 92 5 C93 16 86 27 74 32Z" fill="#f4f1e6" />
        {line('M73 29 C77 20 82 13 88 9', 1.8)}
        <path d="M17 33 C13 15 29 2 48 3 C66 2 82 11 83 29 C84 33 82 36 80 37 Q50 24 20 39Z" fill="#2b8f74" />
        {line('M25 24 C27 15 35 10 43 9', 2.8, '#7fd6b4')}
        <path d="M14 41 Q11 34 18 32 Q50 17 82 30 Q89 32 86 39 Q50 25 14 41Z" fill="#f6e7b8" />
      </>
    ),
    item: (
      <g transform="translate(25 89) rotate(-24) scale(0.74)">
        <path d="M-3 -6 L-3 -32 L3 -32 L3 -6Z" fill="#6f4322" /><path d="M-5 -38 H5 V-31 H-5Z" fill="#6f4322" />
        <path d="M0 -12 C7 -12 13 -3 13 6 C13 15 7 19 0 19 C-7 19 -13 15 -13 6 C-13 -3 -7 -12 0 -12Z" fill="#dc9448" />
        <circle cx={0} cy={4} r={4} fill={INK} stroke="none" />
      </g>
    ),
  },
  seer: {
    cloth: '#3d6fc4', trim: '#e6eefc', hat: true, hood: true,
    detail: <>{collar('#e6eefc')}</>,
    head: (
      <>
        <path d="M50 2 C26 2 11 20 12 44 C12 60 9 76 4 90 L21 93 C26 80 24 62 24 48 C26 36 36 30 50 30 C64 30 74 36 76 48 C76 62 74 80 79 93 L96 90 C91 76 88 60 88 44 C89 20 74 2 50 2Z" fill="#4f86dc" />
        {line('M19 36 C20 22 29 12 40 9', 3, '#a9c8f7')}
        {line('M24 47 C26 36 36 30 50 30 C64 30 74 36 76 47', 4.6, GOLD)}
        {gem('#f59ac0', 30, 5)}
      </>
    ),
    item: <g transform="translate(77 83)"><path d="M-12 17 L12 17 L8 9 L-8 9Z" fill={GOLD} /><circle r={12} fill="#a78bf0" />{line('M-7.4 -2 Q-6 -7.6 -0.8 -8.4', 2.6, '#fff')}{star(2.4, 2.4, 4, '#ffe9a6')}</g>,
  },
  poet: {
    cloth: '#d76a9c', trim: '#fbe3ec',
    detail: <><path d="M29 79 Q50 92 71 79 L75 88 Q50 104 25 88Z" fill="#fbe3ec" /><path d="M43 94 L36 112 L52 112 L54 95Z" fill="#fbe3ec" /></>,
    head: (
      <>
        {line('M21 42 Q50 27 79 42', 2.6, '#3e7a3d')}
        {[[23, 38, -52], [31, 33.5, -40], [40, 31, -24], [60, 31, 24], [69, 33.5, 40], [77, 38, 52]].map(([x, y, r]) => (
          <path key={x} transform={`translate(${x} ${y}) rotate(${r})`} d="M0 4 C-5 1 -4.6 -5 0 -9 C4.6 -5 5 1 0 4Z" fill="#7cc46a" strokeWidth={2} />
        ))}
      </>
    ),
    item: <g transform="translate(79 84) rotate(12) scale(0.8)"><path d="M-3 24 C-10 6 -7 -14 8 -24 C15 -8 11 8 2 16Z" fill="#fff" />{line('M-2 24 C0 8 3 -6 7 -16', 1.8)}</g>,
  },
  paladin: {
    cloth: '#eef2f8', trim: GOLD,
    detail: <>{shoulders('#eef2f8')}<path d="M34 81 L50 90 L66 81 L68 112 L32 112Z" fill="#dfe7f1" /><path d="M50 93 V110 M43 99.5 H57" stroke={GOLD} strokeWidth={4.4} /></>,
    head: (
      <>
        <path d="M20 42 C8 38 4 27 6 17 C11 21 15 21 19 21 C22 25 24 30 24 36Z M80 42 C92 38 96 27 94 17 C89 21 85 21 81 21 C78 25 76 30 76 36Z" fill="#fff" />
        {line('M10 25 C13 28 17 29 20 29 M90 25 C87 28 83 29 80 29', 1.8)}
        {band('#e9eef6', 6)}{gem(GOLD, 29.5, 5)}
      </>
    ),
    item: shield(GOLD, '#fff'),
  },
  explorer: {
    cloth: '#c98a45', trim: '#3f8f6a', hat: true, itemOnLeft: true,
    detail: <><path d="M28 80 Q50 94 72 80 L76 90 Q50 106 24 90Z" fill="#3f8f6a" /><path d="M56 95 L62 112 L74 110 L66 92Z" fill="#3f8f6a" /></>,
    head: (
      <>
        <path d="M24 32 C23 14 31 3 41 4 C47 5 49 8 51 8 C54 7 57 4 62 5 C71 7 77 18 76 32Z" fill="#a8703a" />
        {line('M31 20 C32 13 36 9 40 9', 2.6, '#d9a66c')}
        <path d="M24 24 Q50 17 76 24 L77 33 Q50 27 23 33Z" fill="#5a3a22" />
        <path d="M3 33 C14 36 20 28 50 28 C80 28 86 36 97 33 C92 45 74 39 50 38 C26 39 8 45 3 33Z" fill="#a8703a" />
      </>
    ),
    item: <g transform="translate(23 85)"><circle r={12} fill={GOLD} /><circle r={7.8} fill="#fdf6e0" strokeWidth={1.8} /><path d="M3.8 -5.8 L2.4 1.4 L-3.8 5.8 L-2.4 -1.4Z" fill={RED} strokeWidth={1.4} /></g>,
  },
  warrior: {
    cloth: '#a5643a', trim: STEEL,
    detail: <>{shoulders('#9fb0c2')}<path d="M34 80 L50 92 L66 80 L69 112 L31 112Z" fill="#8a4f2c" />{line('M33 99 H67', 3.4, GOLD)}</>,
    head: <><path d="M77 36 L92 33 L88 41 L94 48 L78 42Z" fill={RED} />{band(RED, 7.5)}{line('M28 30.6 Q38 26.4 48 25.6', 2, '#f59a88')}</>,
    item: sword,
  },
  guardian: {
    cloth: '#4b8bd6', trim: STEEL, hat: true,
    detail: <>{shoulders('#a9bccf')}<path d="M34 81 Q50 92 66 81 L69 112 L31 112Z" fill="#4b8bd6" />{line('M50 90 V112', 2)}</>,
    head: (
      <>
        <path d="M17 42 C14 18 30 4 50 4 C70 4 86 18 83 42 L82 62 L74 58 L74 42 Q50 27 26 42 L26 58 L18 62Z" fill={STEEL} />
        {line('M24 30 C25 19 32 12 41 10', 3, '#fff')}
        <path d="M45 4 H55 L54 34 Q50 32 46 34Z" fill="#4b8bd6" />
        {line('M20 41 Q50 24 80 41', 2)}
      </>
    ),
    item: shield('#4b8bd6', STEEL),
  },
  fighter: {
    cloth: '#e0703c', trim: '#6b4a34', itemOnLeft: true,
    detail: <><path d="M34 88 H66 L69 112 H31Z" fill="#6b4a34" />{line('M34 88 L30 80 M66 88 L70 80', 4)}{line('M40 99 H60', 2, '#a9815f')}</>,
    head: (
      <>
        {band('#6b4a34', 6)}
        <circle cx={37.5} cy={28.5} r={9} fill={GOLD} /><circle cx={62.5} cy={28.5} r={9} fill={GOLD} />
        <circle cx={37.5} cy={28.5} r={5.6} fill="#8fd8ee" strokeWidth={2} /><circle cx={62.5} cy={28.5} r={5.6} fill="#8fd8ee" strokeWidth={2} />
        {line('M35 28 L38 25.4 M60 28 L63 25.4', 2, '#fff')}
      </>
    ),
    item: <g transform="translate(21 84) rotate(-14) scale(0.86)"><path d="M-3 -10 H3 V24 H-3Z" fill={WOOD} /><path d="M-12 -18 H9 L14 -13 L9 -7 H-12Z" fill={STEEL} /></g>,
  },
  artist: {
    cloth: '#f3ead8', trim: '#e0567f', hat: true, itemOnLeft: true,
    detail: <><path d="M34 80 L50 92 L42 101 L28 86Z M66 80 L50 92 L58 101 L72 86Z" fill="#e0567f" /><circle cx={74} cy={101} r={3} fill="#4aa3df" stroke="none" /><circle cx={67} cy={107} r={2.4} fill={GOLD} stroke="none" /></>,
    head: (
      <>
        {line('M47 4 L44 -4', 4.6)}
        <path d="M18 36 C4 33 5 15 22 8 C40 -1 74 1 84 16 C90 26 86 34 80 36 Q50 25 18 36Z" fill="#e0567f" />
        {line('M17 21 C21 14 29 11 37 9', 3, '#f8a5bd')}
        {line('M19 37 Q50 26 80 37', 4.4)}
      </>
    ),
    item: <g transform="translate(21 86) rotate(-16) scale(0.86)"><path d="M-2.6 -6 H2.6 L1.6 26 H-1.6Z" fill={WOOD} /><path d="M-4 -13 H4 V-5 H-4Z" fill={STEEL} /><path d="M-4.6 -13 C-6 -20 0 -23 2 -28 C7 -22 6 -17 4.6 -13Z" fill="#4aa3df" /></g>,
  },
  captain: {
    cloth: '#34456e', trim: GOLD, hat: true,
    detail: <><path d="M36 79 L50 93 L64 79 L68 84 L50 104 L32 84Z" fill="#f4f0e4" /><path d="M6 96 C8 87 17 83 27 83 L29 91 Q16 91 11 100Z M94 96 C92 87 83 83 73 83 L71 91 Q84 91 89 100Z" fill={GOLD} /><circle cx={50} cy={106} r={2.4} fill={GOLD} strokeWidth={1.6} /></>,
    head: (
      <>
        <path d="M22 30 C8 25 7 13 21 8 C38 1 62 1 79 8 C93 13 92 25 78 30Z" fill="#f4f0e4" />
        <path d="M21 25 Q50 15 79 25 L80 36 Q50 26 20 36Z" fill="#34456e" />
        <path d="M22 35 Q50 24 78 35 C74 42 62 38 50 38 C38 38 26 42 22 35Z" fill={INK} />
        {star(50, 19, 8, GOLD)}
      </>
    ),
  },
  miko: {
    cloth: '#fbf7f0', trim: RED, itemOnLeft: true,
    detail: <><path d="M36 79 L54 104 L50 112 L44 112 L28 84Z" fill={RED} /><path d="M64 79 L44 112 L55 112 L72 84Z" fill={RED} /></>,
    head: (
      <>
        {line('M22 38 Q50 25 78 38', 4.8)}{line('M22 38 Q50 25 78 38', 2, GOLD)}
        <g transform="translate(77 32)"><path d="M0 0 C-5 -14 -16 -12 -14 -3 C-13 3 -5 4 0 0Z M0 0 C5 -14 16 -12 14 -3 C13 3 5 4 0 0Z" fill={RED} /><path d="M-2 2 L-7 17 L0 13 L3 2Z M2 2 L9 15 L3 15Z" fill={RED} /><circle r={3.6} fill={GOLD} /></g>
      </>
    ),
    item: <g transform="translate(22 84) scale(0.9)"><path d="M-2.4 8 H2.4 V28 H-2.4Z" fill={RED} /><circle cx={-7} cy={4} r={6.2} fill={GOLD} /><circle cx={7} cy={4} r={6.2} fill={GOLD} /><circle cx={0} cy={-7} r={6.2} fill={GOLD} />{line('M-9.4 5.4 H-4.6 M4.6 5.4 H9.4 M-2.4 -5.6 H2.4', 1.8)}</g>,
  },
  ninja: {
    cloth: '#3a4256', trim: RED, itemOnLeft: true,
    detail: <><path d="M30 78 Q50 90 70 78 L77 88 Q50 104 23 88Z" fill={RED} /><path d="M70 88 L92 84 L88 93 L95 101 L72 97Z" fill={RED} /></>,
    head: <><path d="M23 36 L8 31 L12 39 L6 46 L22 42Z" fill="#3a4256" />{band('#3a4256', 8)}<path d="M37 21.5 Q50 18.5 63 21.5 L63 31.5 Q50 28.5 37 31.5Z" fill={STEEL} strokeWidth={2.2} />{line('M50 22.4 V27 M46.4 24.8 H53.6', 1.8)}</>,
    item: <g transform="translate(23 86) rotate(14)"><path d="M0 -14 L3.6 -3.6 L14 0 L3.6 3.6 L0 14 L-3.6 3.6 L-14 0 L-3.6 -3.6Z" fill={STEEL} /><circle r={2.6} fill={INK} stroke="none" /></g>,
  },
  performer: {
    cloth: '#8a4fc4', trim: '#ffd35c', hat: true,
    detail: <path d="M26 82 L32 98 L40 88 L50 103 L60 88 L68 98 L74 82 Q50 72 26 82Z" fill="#ffd35c" />,
    head: (
      <>
        <path d="M50 22 C44 2 24 -6 10 6 C2 14 2 24 4 31 C12 22 17 24 18 38 Q34 29 50 29Z" fill="#8a4fc4" />
        <path d="M50 22 C56 2 76 -6 90 6 C98 14 98 24 96 31 C88 22 83 24 82 38 Q66 29 50 29Z" fill="#f08a3c" />
        {line('M15 12 C22 5 32 6 39 13', 2.8, '#c9a0ec')}
        <circle cx={4.5} cy={34} r={4.6} fill="#ffd35c" /><circle cx={95.5} cy={34} r={4.6} fill="#ffd35c" />
        <path d="M17 41 Q50 23 83 41 L82 34 Q50 17 18 34Z" fill="#ffd35c" />
      </>
    ),
    item: <g transform="translate(77 87) rotate(12)"><path d="M-10 -10 H10 V10 H-10Z" fill="#fff" />{[[-4.6, -4.6], [4.6, -4.6], [0, 0], [-4.6, 4.6], [4.6, 4.6]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r={2} fill={x === 0 ? RED : INK} stroke="none" />)}</g>,
  },
};
