import type { CSSProperties } from 'react';
import { isNovice, type HeroClass } from '@aozoraquest/core';
import { AllyFace } from './ally-face/ally-face';
import { getJobEquipment } from './job-equipment';

interface AvatarProps {
  src?: string | undefined;
  alt?: string;
  size?: number;
  style?: CSSProperties;
  /** 表示したい本人のジョブ。指定すると装備と accent リングが重なる。 */
  archetype?: HeroClass | null | undefined;
}

/** 写真のまわりの、ジョブの色の輪 (外側に 4px)。 */
const jobRing = (color: string) => `0 0 0 2px rgba(0,0,0,0.9), 0 0 0 4px ${color}`;

/**
 * 円形アバター。archetype を渡すと、写真にはジョブに応じた装備アイコンを周囲に配置する。
 * 写真が無ければ装備ごと描いた絵 (AllyFace) なので、まわりの装備アイコンは付けない。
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
    boxShadow: equipment ? jobRing(equipment.accentColor) : 'none',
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
    <AllyFace archetype={archetype} size={size} />
  ) : (
    <div aria-hidden style={{ width: '100%', height: '100%' }} />
  );

  return (
    <span style={outer}>
      <span style={inner}>{imgEl}</span>
      {src && equipment && (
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

/** 一覧・「だれの？」用の小さな顔 (装備の飾りを付けない。行からはみ出さない)。写真が無ければ名前とジョブの絵 (name が無ければ主人公の顔)。
 *  ring は、写真のときだけジョブの色の輪を付ける (つよさ)。 */
export function FaceIcon({ src, name, archetype, size = 20, ring = false }: { src?: string | null | undefined; name?: string | undefined; archetype: HeroClass; size?: number; ring?: boolean }) {
  const ringed = ring && !!src && !isNovice(archetype);
  // 輪は size の中におさめる (まわりの字や窓の端にかからない)。
  const inner = ringed ? size - 8 : size;
  return (
    <span aria-hidden data-job-ring={ringed ? archetype : undefined} style={{ display: 'inline-block', width: inner, height: inner, minWidth: inner, margin: ringed ? 4 : undefined, borderRadius: '50%', overflow: 'hidden', verticalAlign: 'middle', boxShadow: ringed ? jobRing(getJobEquipment(archetype).accentColor) : '0 0 0 1px rgba(0,0,0,0.6)' }}>
      {src ? <img src={src} alt="" width={size * 2} height={size * 2} style={{ width: '100%', height: '100%', display: 'block', objectFit: 'cover' }} /> : <AllyFace name={name} archetype={archetype} size={size} />}
    </span>
  );
}
