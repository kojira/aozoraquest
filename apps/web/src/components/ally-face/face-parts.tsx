import { INK, tone } from './tone';

/**
 * 顔の部品 (輪郭・目・眉・口)。座標は 100×100 の胸像で、顔の中心は x=50。
 * 目と眉は向かって左だけを持ち、右は左右を返して描く (ひとみの光だけは返さない)。
 */

/** 輪郭。髪の生え際までの頭全体 (上は髪でかくれる)。 */
export const HEADS = {
  oval: 'M27 45 C27 61 36 72 46 76 Q50 77.5 54 76 C64 72 73 61 73 45 C73 28 64 20 50 20 C36 20 27 28 27 45Z',
  round: 'M26 46 C25 62 34 75.5 50 75.5 C66 75.5 75 62 74 46 C74 28 64 20 50 20 C36 20 26 28 26 46Z',
  sharp: 'M27 45 C27 58 32 65 46 76.5 Q50 79 54 76.5 C68 65 73 58 73 45 C73 28 64 20 50 20 C36 20 27 28 27 45Z',
  strong: 'M26.5 45 L27.5 59 Q29 67 41 75 Q50 79 59 75 Q71 67 72.5 59 L73.5 45 C73.5 28 64 20 50 20 C36 20 26.5 28 26.5 45Z',
  soft: 'M26 46 C23.5 60 31 68.5 43 74 Q50 77 57 74 C69 68.5 76.5 60 74 46 C74 28 64 20 50 20 C36 20 26 28 26 46Z',
} as const;
export type HeadShape = keyof typeof HEADS;

interface EyeDef {
  /** 白目。無ければ閉じた目 (lash だけ)。 */
  white?: string;
  /** ひとみ [cx, cy, rx, ry]。 */
  iris?: readonly [number, number, number, number];
  lash: string;
  /** まつげ・下まぶたなどの細い線。 */
  fine?: string;
}
/** 目 (中心が 0,0。-x が外側)。 */
export const EYES: Record<'round' | 'lash' | 'droop' | 'almond' | 'sharp' | 'sleepy' | 'smile', EyeDef> = {
  round: { white: 'M-6.3 0 C-6 -8 5.5 -8.5 6 0 C6 7.5 -5.5 8 -6.3 0Z', iris: [0.3, 0.3, 4.9, 6.4], lash: 'M-7.2 -0.5 C-6 -9 5 -9.6 6.6 -2' },
  lash: { white: 'M-6.5 0 C-6 -8 5.5 -8.5 6 0.5 C5.5 7.5 -5 8 -6.5 0Z', iris: [0.3, 0.2, 4.8, 6.4], lash: 'M-8.6 -3 C-7.5 -1.5 -7 -2.5 -6 -4.5 C-3 -9 4.5 -9 6.6 -1.5', fine: 'M-7.2 0.2 L-9.6 -0.2' },
  droop: { white: 'M-6.8 2 C-6.5 -5 4 -9 6.2 -1.5 C6.5 6 -5 8.5 -6.8 2Z', iris: [0, 0.4, 4.7, 5.9], lash: 'M-8 3 C-7 -4.5 3 -9.5 6.8 -3', fine: 'M-5 -7.4 Q-1 -10.8 4 -8.6' },
  almond: { white: 'M-7 -2.5 C-4 -7 4 -6.5 6.2 1.5 C4.5 6.5 -4.5 6.5 -7 -2.5Z', iris: [0, 0, 4.4, 5.5], lash: 'M-8.8 -4.6 C-5 -7.8 4 -7.4 6.8 1', fine: 'M-5 -8.4 Q0 -10 4.6 -6.6' },
  sharp: { white: 'M-7 -3 L6.2 0.5 C5 5.5 -4.5 5.5 -7 -3Z', iris: [0, 0.6, 3.8, 4.3], lash: 'M-9 -5 L-6 -3.9 C-2 -4.2 4 -2.4 7 1', fine: 'M-3.4 5.4 Q0 6.2 2.6 5.2' },
  sleepy: { white: 'M-6.8 -1 L6.2 -1.2 C6 6 -5.5 7 -6.8 -1Z', iris: [0, 1.3, 4.4, 4.6], lash: 'M-8 0.3 Q-7 -1.8 0 -1.9 T6.8 -1', fine: 'M-5 -5 Q0 -6.6 4.6 -5' },
  smile: { lash: 'M-6.8 2.5 C-5 -4.5 4 -5.5 6.4 1.5', fine: 'M-7 2.5 L-9 1.2' },
};
export type EyeShape = keyof typeof EYES;

/** 眉 (中心が 0,0。-x が外側)。 */
export const BROWS = {
  soft: { d: 'M-6 1.2 Q-1 -2.4 5 0', w: 2.2 },
  flat: { d: 'M-6 0 L5 0.4', w: 2.6 },
  bold: { d: 'M-7 -2 L5.5 2', w: 3.6 },
  keen: { d: 'M-7 -2.2 Q-2 -2 5 2', w: 2.3 },
  worry: { d: 'M-6 2.4 Q-1 0.6 4.5 -1.8', w: 2.2 },
  arch: { d: 'M-6.5 1.6 Q-3 -3.4 5 -0.4', w: 2 },
  dot: { d: 'M-1.6 -0.6 L1.8 -0.4', w: 4 },
} as const;
export type BrowShape = keyof typeof BROWS;

const OPEN = '#8f2f3c';
const TONGUE = '#ef8a86';
/** 口 (中心が 50,67)。 */
export const MOUTHS = {
  smile: <path d="M45 66 Q50 70.5 55 66" />,
  open: <><path d="M44 65 Q50 66.6 56 65 C55.6 72.5 44.4 72.5 44 65Z" fill={OPEN} /><path d="M46.6 69.4 Q50 67.2 53.4 69.4 Q50 72 46.6 69.4Z" fill={TONGUE} stroke="none" /></>,
  grin: <path d="M43 65 Q50 67 57 64.6 C56 71.5 45.5 72 43 65Z" fill="#fff" />,
  calm: <path d="M46.8 67 Q50 68.4 53.2 67" />,
  firm: <path d="M45.5 67.4 L54.5 67" />,
  smirk: <path d="M45.5 68 Q51 69.4 55.6 65.4 M55 64.2 L56.8 66" />,
  cat: <path d="M44.6 66 Q47.3 69.6 50 66.6 Q52.7 69.6 55.4 66" />,
  fang: <><path d="M44.5 65.6 Q50 70 55.5 65.6" /><path d="M52 68 L53.4 71 L55 66.6Z" fill="#fff" strokeWidth={1.1} /></>,
  oh: <ellipse cx={50} cy={67.6} rx={2.6} ry={3} fill={OPEN} />,
} as const;
export type MouthShape = keyof typeof MOUTHS;

/** 顔の特徴 (1 人に 1 つまで)。 */
export const MARKS = {
  freckles: <path d="M33 62.2 v.1 M36.5 64 v.1 M39 61.8 v.1 M61 61.8 v.1 M63.5 64 v.1 M67 62.2 v.1" stroke="#a5603c" strokeWidth={1.7} />,
  mole: <circle cx={61} cy={64} r={1.1} fill={INK} stroke="none" />,
  scar: <path d="M64 58.5 L70 65 M69 59.5 L65.6 64" stroke="#a84e42" strokeWidth={1.7} />,
  tape: <path d="M44.5 58.6 L55.5 57.4 L55.9 61 L44.9 62.2Z" fill="#fff6e2" strokeWidth={1.3} />,
  glasses: <><rect x={29} y={44.5} width={19} height={17} rx={7.5} /><rect x={52} y={44.5} width={19} height={17} rx={7.5} /><path d="M48 51 Q50 49.4 52 51" /></>,
  beard: <path d="M40 73 Q50 70.5 60 73 Q56 78 50 78.5 Q44 78 40 73Z" />,
} as const;
export type MarkShape = keyof typeof MARKS;

const LEFT = 'translate(38.6 53)';
const RIGHT = 'translate(61.4 53) scale(-1 1)';

export function Eyes({ shape, color }: { shape: EyeShape; color: string }) {
  const e = EYES[shape];
  const [cx, cy, rx, ry] = e.iris ?? [0, 0, 0, 0];
  const half = (
    <>
      {e.white && <path d={e.white} fill="#fff" />}
      {e.iris && (
        <>
          <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill={tone(color, 0.55)} />
          <ellipse cx={cx} cy={cy + ry * 0.34} rx={rx * 0.82} ry={ry * 0.58} fill={color} />
          <ellipse cx={cx} cy={cy + ry * 0.62} rx={rx * 0.52} ry={ry * 0.24} fill={tone(color, 1.5)} />
          <ellipse cx={cx} cy={cy - ry * 0.05} rx={rx * 0.44} ry={ry * 0.46} fill={INK} />
        </>
      )}
      <path d={e.lash} fill="none" stroke={INK} strokeWidth={2.9} strokeLinecap="round" strokeLinejoin="round" />
      {e.fine && <path d={e.fine} fill="none" stroke={INK} strokeWidth={1.2} strokeLinecap="round" opacity={0.75} />}
    </>
  );
  return (
    <>
      <g transform={LEFT}>{half}</g>
      <g transform={RIGHT}>{half}</g>
      {e.iris && [38.6 + cx, 61.4 - cx].map((x) => (
        <g key={x} fill="#fff">
          <ellipse cx={x - rx * 0.36} cy={53 + cy - ry * 0.34} rx={rx * 0.36} ry={ry * 0.3} />
          <circle cx={x + rx * 0.42} cy={53 + cy + ry * 0.42} r={rx * 0.17} />
        </g>
      ))}
    </>
  );
}

export function Brows({ shape, color, leftOnly }: { shape: BrowShape; color: string; leftOnly: boolean }) {
  const b = BROWS[shape];
  return (
    <g fill="none" stroke={color} strokeWidth={b.w} strokeLinecap="round" strokeLinejoin="round">
      <path transform="translate(38.4 41.6)" d={b.d} />
      {!leftOnly && <path transform="translate(61.6 41.6) scale(-1 1)" d={b.d} />}
    </g>
  );
}
