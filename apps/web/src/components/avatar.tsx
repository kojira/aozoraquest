import type { CSSProperties } from 'react';
import { isNovice, type HeroClass } from '@aozoraquest/core';
import { getJobEquipment, jobColorOf } from './job-equipment';

interface AvatarProps {
  src?: string | undefined;
  alt?: string;
  size?: number;
  style?: CSSProperties;
  /** 表示したい本人のジョブ。指定すると装備と accent リングが重なる。 */
  archetype?: HeroClass | null | undefined;
}

/**
 * 円形アバター。archetype を渡すとジョブに応じた装備アイコンを周囲に配置する。
 */
export function Avatar({ src, alt = '', size = 32, style, archetype }: AvatarProps) {
  const equipment = archetype && !isNovice(archetype) ? getJobEquipment(archetype) : null;

  const outer: CSSProperties = {
    position: 'relative',
    width: size,
    height: size,
    minWidth: size,
    flexShrink: 0,
    display: 'inline-block',
    isolation: 'isolate',
    ...style,
  };

  const inner: CSSProperties = {
    width: size,
    height: size,
    borderRadius: '50%',
    overflow: 'hidden',
    backgroundColor: 'var(--color-overlay-soft)',
    boxShadow: equipment
      ? `0 0 0 2px rgba(0,0,0,0.9), 0 0 0 4px ${equipment.accentColor}`
      : 'none',
    display: 'block',
  };

  const img: CSSProperties = {
    width: '100%',
    height: '100%',
    display: 'block',
    objectFit: 'cover',
  };

  const imgEl = src ? (
    <img
      src={src}
      alt={alt}
      width={size * 2}
      height={size * 2}
      loading="lazy"
      decoding="async"
      style={img}
    />
  ) : archetype ? (
    <JobFace archetype={archetype} />
  ) : (
    <div aria-hidden style={{ width: '100%', height: '100%' }} />
  );

  return (
    <span style={outer}>
      <span style={inner}>{imgEl}</span>
      {equipment && (
        <>
          {/* body: 顔の下に重ねる衣装 (巫女装束など)。face より後ろ */}
          {equipment.body && (
            <span
              aria-hidden
              style={{
                position: 'absolute',
                left: '50%',
                top: `${Math.round(size * 0.88)}px`,
                transform: 'translateX(-50%)',
                width: Math.round(size),
                height: Math.round(size * 0.5),
                pointerEvents: 'none',
                display: 'block',
                lineHeight: 0,
                zIndex: -1,
              }}
            >
              {equipment.body}
            </span>
          )}
          {/* primary: 右下コーナー */}
          {equipment.primary && (
            <span
              aria-hidden
              style={{
                position: 'absolute',
                right: `-${Math.round(size * 0.2)}px`,
                bottom: `-${Math.round(size * 0.2)}px`,
                width: Math.round(size * 0.62),
                height: Math.round(size * 0.62),
                pointerEvents: 'none',
                display: 'block',
                lineHeight: 0,
              }}
            >
              {equipment.primary}
            </span>
          )}
          {/* primaryLeft: 左下コーナー (primary のミラー) */}
          {equipment.primaryLeft && (
            <span
              aria-hidden
              style={{
                position: 'absolute',
                left: `-${Math.round(size * 0.2)}px`,
                bottom: `-${Math.round(size * 0.2)}px`,
                width: Math.round(size * 0.62),
                height: Math.round(size * 0.62),
                pointerEvents: 'none',
                display: 'block',
                lineHeight: 0,
              }}
            >
              {equipment.primaryLeft}
            </span>
          )}
          {/* secondary: 左上コーナー */}
          {equipment.secondary && (
            <span
              aria-hidden
              style={{
                position: 'absolute',
                left: `-${Math.round(size * 0.12)}px`,
                top: `-${Math.round(size * 0.12)}px`,
                width: Math.round(size * 0.44),
                height: Math.round(size * 0.44),
                pointerEvents: 'none',
                display: 'block',
                lineHeight: 0,
              }}
            >
              {equipment.secondary}
            </span>
          )}
          {/* leftSide: キャラの右手 (viewer の左) — 剣などの攻撃装備 */}
          {equipment.leftSide && (
            <span
              aria-hidden
              style={{
                position: 'absolute',
                left: `-${Math.round(size * 0.42)}px`,
                top: `${Math.round(size * 0.2)}px`,
                width: Math.round(size * 0.6),
                height: Math.round(size * 0.6),
                pointerEvents: 'none',
                display: 'block',
                lineHeight: 0,
                zIndex: 1,
              }}
            >
              {equipment.leftSide}
            </span>
          )}
          {/* rightSide: キャラの左手 (viewer の右) — 盾などの防御装備 */}
          {equipment.rightSide && (
            <span
              aria-hidden
              style={{
                position: 'absolute',
                right: `-${Math.round(size * 0.42)}px`,
                top: `${Math.round(size * 0.2)}px`,
                width: Math.round(size * 0.6),
                height: Math.round(size * 0.6),
                pointerEvents: 'none',
                display: 'block',
                lineHeight: 0,
                zIndex: 1,
              }}
            >
              {equipment.rightSide}
            </span>
          )}
          {/* crown: 頭上中央 */}
          {equipment.crown && (
            <span
              aria-hidden
              style={{
                position: 'absolute',
                left: '50%',
                top: `-${Math.round(size * 0.68)}px`,
                transform: 'translateX(-50%)',
                width: Math.round(size * 1.05),
                height: Math.round(size * 0.8),
                pointerEvents: 'none',
                display: 'block',
                lineHeight: 0,
                zIndex: 2,
              }}
            >
              {equipment.crown}
            </span>
          )}
        </>
      )}
    </span>
  );
}

/** 写真の無い人 (ギルドの仲間・アバター未設定の主人公) の顔。16×16 のドット絵の胸像で、服と背景はジョブの色 (#1071)。 */
const FACE_ROWS = [
  '................',
  '.....HHHHHH.....',
  '....HHHHHHHH....',
  '...HHHHHHHHHH...',
  '...HHSSSSSSHH...',
  '...HSSSSSSSSH...',
  '...HSSESSESSH...',
  '...HSSESSESSH...',
  '....SSSSSSSS....',
  '....SSSMMSSS....',
  '.....SSSSSS.....',
  '.......SS.......',
  '...BBBBBBBBBB...',
  '..BBBBBBBBBBBB..',
  '.BBBBBBBBBBBBBB.',
  '.BBBBBBBBBBBBBB.',
] as const;
const FACE_FILL: Record<string, string> = { H: '#3a2a1e', S: '#f2c9a0', E: '#2a1a12', M: '#c2665a' };

function JobFace({ archetype }: { archetype: HeroClass }) {
  const color = jobColorOf(archetype);
  return (
    <svg data-job-face={archetype} aria-hidden viewBox="0 0 16 16" width="100%" height="100%" shapeRendering="crispEdges" style={{ display: 'block', background: '#1c1c28' }}>
      <rect width={16} height={16} fill={color} opacity={0.35} />
      {FACE_ROWS.flatMap((row, y) => [...row].map((ch, x) => (ch === '.' ? null : <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={ch === 'B' ? color : FACE_FILL[ch]} />)))}
    </svg>
  );
}

/** 一覧・「だれの？」用の小さな顔 (装備の飾りを付けない。行からはみ出さない)。写真が無ければジョブの顔。 */
export function FaceIcon({ src, archetype, size = 20 }: { src?: string | null | undefined; archetype: HeroClass; size?: number }) {
  return (
    <span aria-hidden style={{ display: 'inline-block', width: size, height: size, minWidth: size, borderRadius: '50%', overflow: 'hidden', verticalAlign: 'middle', boxShadow: '0 0 0 1px rgba(0,0,0,0.6)' }}>
      {src ? <img src={src} alt="" width={size * 2} height={size * 2} style={{ width: '100%', height: '100%', display: 'block', objectFit: 'cover' }} /> : <JobFace archetype={archetype} />}
    </span>
  );
}
