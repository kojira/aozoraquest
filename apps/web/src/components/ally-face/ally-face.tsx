import { memo } from 'react';
import type { HeroClass } from '@aozoraquest/core';
import { jobColorOf } from '../job-equipment';
import { Brows, Eyes, HEADS, MARKS, MOUTHS } from './face-parts';
import { BACKS, BANGS, bangPath } from './hair-parts';
import { JOB_WEAR } from './job-wear';
import { faceLookOf, type FaceLook } from './looks';
import { INK, tone } from './tone';

/** この大きさ (px) までは、髪・肌・目・服の色だけの絵にする。 */
const SIMPLE_MAX_PX = 20;

/** 太い線で描く組 (線の色・太さ・つなぎ目を中の部品が受けつぐ)。 */
const INKED = { stroke: INK, strokeWidth: 3, strokeLinejoin: 'round', strokeLinecap: 'round' } as const;

/** 写真の無い人の顔の絵 (D-ALLYFACE-001)。顔は名前から、服と装備はジョブから決まる。name が無ければ主人公の顔。 */
export const AllyFace = memo(function AllyFace({ name, archetype, size }: { name?: string | undefined; archetype: HeroClass; size: number }) {
  const look = faceLookOf(name);
  const simple = size <= SIMPLE_MAX_PX;
  const bg = jobColorOf(archetype);
  return (
    <svg data-job-face={archetype} data-face-detail={simple ? 'simple' : 'full'} aria-hidden viewBox={simple ? '0 0 100 100' : '-12 -16 124 124'} width="100%" height="100%" style={{ display: 'block', background: tone(bg, 0.58) }}>
      {simple ? <SimpleBust look={look} archetype={archetype} /> : <><circle cx={50} cy={46} r={54} fill={tone(bg, 0.78)} /><Bust look={look} archetype={archetype} /></>}
    </svg>
  );
});

/** 小さい絵: 線は外側だけ、頭の装備と持ち物は描かない (髪の色と服の色で見分ける)。 */
function SimpleBust({ look, archetype }: { look: FaceLook; archetype: HeroClass }) {
  const back = BACKS[look.back];
  return (
    <>
      <path d={`${back.d} ${back.high ?? ''}`} fill={tone(look.hair, 0.8)} stroke={INK} strokeWidth={4.4} strokeLinejoin="round" />
      <path d="M2 104 C2 82 20 70 50 70 C80 70 98 82 98 104Z" fill={JOB_WEAR[archetype].cloth} stroke={INK} strokeWidth={5} />
      <g transform="translate(-7 -7) scale(1.14)" strokeLinejoin="round">
        <path d={HEADS[look.head]} fill={look.skin} stroke={INK} strokeWidth={5} />
        <path d={bangPath(look.bang, false)} fill={look.hair} stroke={INK} strokeWidth={4.4} />
        <path d="M38.6 50 V58 M61.4 50 V58" stroke={INK} strokeWidth={6.4} strokeLinecap="round" />
      </g>
    </>
  );
}

function Bust({ look, archetype }: { look: FaceLook; archetype: HeroClass }) {
  const wear = JOB_WEAR[archetype];
  const { skin, hair } = look;
  const hat = !!wear.hat;
  const back = BACKS[wear.hood ? 'short' : look.back];
  const skinShade = tone(skin, 0.82);
  const hairShade = tone(hair, 0.72);
  const ties = hat && back.high ? [] : back.ties ?? [];
  return (
    <>
      <g {...INKED}>
        {!hat && back.high && <path d={back.high} fill={hair} />}
        <path d={back.d} fill={hairShade} />
        <path d="M-2 116 C-2 94 16 84 40 80 L60 80 C84 84 102 94 102 116Z" fill={wear.cloth} />
        <path d="M42 68 V82 Q50 90 58 82 V68Z" fill={skinShade} />
        {wear.detail}
        <path d="M27 50 C20 46 17 53 20.5 59 C22.5 63 26 63.5 28.5 61Z M73 50 C80 46 83 53 79.5 59 C77.5 63 74 63.5 71.5 61Z" fill={skin} />
        <path d={HEADS[look.head]} fill={skin} />
      </g>
      {/* 前髪がひたいに落とす影 */}
      <path d="M28.5 44 C34 52 41 50 47 48 C56 50 66 52 71.5 44 L71.5 36 L28.5 36Z" fill={skinShade} opacity={0.75} />
      <g fill="#ef7f78" opacity={0.42}><ellipse cx={36.4} cy={63} rx={4.2} ry={2.4} /><ellipse cx={63.6} cy={63} rx={4.2} ry={2.4} /></g>
      <Eyes shape={look.eyes} color={look.eye} />
      <path d="M50 58.6 Q51.8 60.8 49.6 61" fill="none" stroke={tone(skin, 0.58)} strokeWidth={1.7} strokeLinecap="round" />
      <g {...INKED} fill="none" strokeWidth={2.1}>
        {look.mark && <g fill={look.mark === 'beard' ? hairShade : 'none'}>{MARKS[look.mark]}</g>}
        {MOUTHS[look.mouth]}
      </g>
      <g {...INKED}>
        <path d={bangPath(look.bang, hat)} fill={hair} />
        <path d={BANGS[look.bang].flow} fill="none" stroke={hairShade} strokeWidth={1.9} />
        {!hat && <path d="M29 25 C33 19 39 16.5 44 16" fill="none" stroke={tone(hair, 1.5)} strokeWidth={3.6} />}
        {back.braid && (
          <g transform={wear.itemOnLeft ? 'translate(100 0) scale(-1 1)' : undefined} strokeWidth={2.4}>
            <path d={back.braid.tuft} fill={hair} />
            {back.braid.strands.map((d) => <path key={d} d={d} fill={hair} />)}
            <path d={back.braid.tie} fill={wear.trim} />
          </g>
        )}
        {ties.map(([x, y]) => <circle key={x} cx={x} cy={y} r={3.8} fill={wear.trim} strokeWidth={2.2} />)}
      </g>
      <Brows shape={look.brow} color={tone(hair, 0.5)} leftOnly={look.bang === 'cover'} />
      <g {...INKED}>{wear.head}{wear.item}</g>
    </>
  );
}
