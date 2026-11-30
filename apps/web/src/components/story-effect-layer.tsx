import { useEffect, useRef } from 'react';
import brotherSilhouette from '@/assets/story/brother-silhouette.webp';
import type { StoryEffectState, TransientStoryEffect } from '@/lib/story-effects';
import { StoryShowArt } from './story-show-art';

/** 送り面 (900) と窓 (901) の間。DOM 上は送り面の後に置くので同じ z でも上に重なる。 */
const STORY_EFFECT_Z = 900;
const FILL: React.CSSProperties = { position: 'absolute', inset: 0, pointerEvents: 'none' };

/**
 * 会話窓の演出を地図枠 (anchor="map" の position:relative 祖先) に描く (D-STORY-007)。
 * 持続 (暗転・シルエット・絵) は state、一過性 (flash/tint/shake) は transient を playKey ごとに一度だけ再生。
 * ゆれ (shake) は地図枠 (この層の親) をゆらす: 層の下の地図も一緒に動いて見えるよう、親へ CSS の印を付ける。
 * reduced-motion では持続を即時切替にし、一過性は呼出側が渡さない。
 */
export function StoryEffectLayer({ state, transient, playKey, reduced }: {
  state: StoryEffectState;
  transient: readonly TransientStoryEffect[];
  playKey: string;
  reduced: boolean;
}) {
  const fade = (ms: number) => (reduced ? 'none' : `opacity ${ms}ms ease`);
  return (
    <div data-testid="story-effect-layer" aria-hidden style={{ ...FILL, zIndex: STORY_EFFECT_Z, overflow: 'hidden' }}>
      <div data-testid="story-black" style={{ ...FILL, background: '#05070d', opacity: state.black ? 1 : 0, transition: fade(600) }} />
      {/* 会話イラストと同じ範囲 (窓より上) に逆光シルエット。顔・色は持たない単色 webp。 */}
      <div data-testid="story-silhouette" style={{ position: 'absolute', top: '0.5em', bottom: 'calc(35% + 2.5em)', left: 0, right: 0,
        display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: state.silhouette ? 1 : 0, transition: fade(800),
        // 初出 (層のマウント) でも 800ms かけて浮かべる。transition はマウント時に走らないため animation で補う。
        animation: reduced ? undefined : 'aq-story-silhouette-in 800ms ease backwards' }}>
        <div style={{ ...FILL, background: 'radial-gradient(ellipse 45% 50% at 50% 55%, rgba(170,195,255,.55), rgba(90,115,180,.22) 45%, transparent 75%)' }} />
        {state.silhouette && (
          <img src={brotherSilhouette} alt="" style={{ position: 'relative', maxWidth: '92%', maxHeight: '100%', objectFit: 'contain',
            filter: 'drop-shadow(0 0 2px #dfe8ff) drop-shadow(0 0 14px rgba(160,190,255,.7))' }} />
        )}
      </div>
      {/* 絵 (D-HOMURA-SHOW-001)。出した行を鍵にして、後の行で動きをくり返さない。 */}
      {state.shown && <StoryShowArt key={`${state.shown.art}@${state.shown.at}`} art={state.shown.art} motion={state.shown.motion} />}
      {transient.map((e, i) => e.kind === 'shake'
        ? <ShakeParent key={`${playKey}-${i}`} />
        : (
          <div key={`${playKey}-${i}`} data-testid={`story-${e.kind}-${e.color}`} className={`aq-story-${e.kind}`}
            style={{ ...FILL, background: e.color === 'white' ? '#fff' : e.kind === 'flash' ? '#ff3b30' : 'rgba(220,30,20,.45)', opacity: 0 }} />
        ))}
      <style>{`
@keyframes aq-story-flash { 0% { opacity: 0; } 15% { opacity: 1; } 45% { opacity: 1; } 100% { opacity: 0; } }
@keyframes aq-story-silhouette-in { from { opacity: 0; } }
@keyframes aq-story-tint { 0% { opacity: 0; } 20% { opacity: 1; } 100% { opacity: 0; } }
.aq-story-flash { animation: aq-story-flash 700ms ease-out both; }
.aq-story-tint { animation: aq-story-tint 1600ms ease-out both; }
@keyframes aq-story-shake { 0%, 100% { transform: translate(0, 0); } 15% { transform: translate(-7px, 3px); } 30% { transform: translate(6px, -4px); } 45% { transform: translate(-5px, -2px); } 60% { transform: translate(4px, 4px); } 80% { transform: translate(-2px, 1px); } }
.aq-story-shaking { animation: aq-story-shake 650ms ease-out; }
@keyframes aq-show-descend { from { transform: translateY(-120%); opacity: 0; } 30% { opacity: 1; } to { transform: translateY(0); opacity: 1; } }
@keyframes aq-show-rise { from { transform: translateY(40%) scale(.85); opacity: 0; } to { transform: translateY(0) scale(1); opacity: 1; } }
@keyframes aq-show-appear { from { transform: scale(.6); opacity: 0; } 60% { transform: scale(1.08); opacity: 1; } to { transform: scale(1); opacity: 1; } }
@keyframes aq-show-fly-away { 0% { transform: translateY(0); opacity: 1; } 20% { transform: translateY(6%) scale(1.04); opacity: 1; } 100% { transform: translateY(-160%) scale(.7); opacity: 0; } }
@keyframes aq-show-trail { 0% { opacity: 0; transform: scaleY(0); } 25% { opacity: .9; } 100% { opacity: 0; transform: scaleY(1); } }
.aq-show-descend { animation: aq-show-descend 1400ms cubic-bezier(.2,.7,.3,1) both; }
.aq-show-rise { animation: aq-show-rise 1100ms ease-out both; }
.aq-show-appear { animation: aq-show-appear 600ms ease-out both; }
.aq-show-fly-away { animation: aq-show-fly-away 1600ms cubic-bezier(.5,0,.8,.4) 300ms both; }
.aq-show-trail { position: absolute; left: calc(50% - 6px); width: 12px; top: -10%; bottom: 40%; transform-origin: bottom;
  background: linear-gradient(to top, rgba(20,20,40,.95), rgba(60,60,110,.55) 60%, transparent); filter: blur(2px); animation: aq-show-trail 1900ms ease-out 300ms both; }
@media (prefers-reduced-motion: reduce) {
  .aq-story-flash, .aq-story-tint, .aq-show-trail { display: none; }
  .aq-show-descend, .aq-show-rise, .aq-show-appear { animation: none; }
  .aq-show-fly-away { animation: none; opacity: .5; }
  .aq-story-shaking { animation: none; }
}
`}</style>
    </div>
  );
}

/** 地図枠 (この層の親) を 1 回ゆらす。印を付けて、アニメが終わったら外す。 */
function ShakeParent() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const frame = ref.current?.closest('[data-testid="story-effect-layer"]')?.parentElement;
    if (!frame) return;
    frame.classList.remove('aq-story-shaking');
    void frame.offsetWidth; // 続けてゆらすとき、アニメを頭から
    frame.classList.add('aq-story-shaking');
    const off = () => frame.classList.remove('aq-story-shaking');
    const end = (e: AnimationEvent) => { if (e.target === frame) off(); }; // 子 (閃光など) のアニメの終わりでは外さない
    frame.addEventListener('animationend', end);
    return () => { frame.removeEventListener('animationend', end); off(); };
  }, []);
  return <span ref={ref} data-testid="story-shake" hidden />;
}
