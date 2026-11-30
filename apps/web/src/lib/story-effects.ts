import type { StoryEffect, StoryShowMotion } from '@aozoraquest/core';
import type { DialogueLine } from '@/lib/dialogue';

/** 会話窓の持続演出 (暗転・シルエット)。窓が閉じれば消える = 会話の外へ漏れない。 */
export interface StoryEffectState {
  black: boolean;
  silhouette: boolean;
  /** 地図枠に出ている絵 (D-HOMURA-SHOW-001)。motion は出たときの動き。`at` = その絵を出した行。 */
  shown?: { art: string; motion: StoryShowMotion; at: number };
}

/** 行 0..index の fade / silhouette を畳み込んだ持続状態 (D-STORY-007)。 */
export function storyEffectState(lines: readonly DialogueLine[], index: number): StoryEffectState {
  const st: StoryEffectState = { black: false, silhouette: false };
  for (let i = 0; i <= index && i < lines.length; i++) {
    for (const e of lines[i]!.effects ?? []) {
      if (e.kind === 'fade') st.black = e.to === 'black';
      else if (e.kind === 'silhouette') st.silhouette = e.show;
      else if (e.kind === 'show') st.shown = { art: e.art, motion: e.motion ?? 'appear', at: i };
      else if (e.kind === 'hide') delete st.shown;
    }
  }
  // 飛び去った絵は、その行を過ぎたら消えたまま (次の行で飛び去りをもう一度見せない)。
  if (st.shown?.motion === 'fly-away' && st.shown.at < index) delete st.shown;
  return st;
}

/** その行で一度だけ再生する一過性の演出 (flash / tint / shake)。reduced-motion では再生しない。 */
export type TransientStoryEffect = Extract<StoryEffect, { kind: 'flash' | 'tint' | 'shake' }>;
export function transientStoryEffects(line: DialogueLine | undefined, reduced: boolean): TransientStoryEffect[] {
  if (reduced || !line?.effects) return [];
  return line.effects.filter((e): e is TransientStoryEffect => e.kind === 'flash' || e.kind === 'tint' || e.kind === 'shake');
}
