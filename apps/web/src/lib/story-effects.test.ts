import { describe, expect, it } from 'vitest';
import { storyEffectState, transientStoryEffects } from './story-effects';
import type { DialogueLine } from './dialogue';

const LINES: DialogueLine[] = [
  { text: '……ここは、どこ？', effects: [{ kind: 'fade', to: 'black' }] },
  { text: 'シルエット', effects: [{ kind: 'silhouette', show: true }] },
  { speaker: '？？？', text: 'やっと届いた。' },
  { speaker: 'Blueskyちゃん', text: '……きこえる？', effects: [{ kind: 'fade', to: 'clear' }, { kind: 'silhouette', show: false }, { kind: 'flash', color: 'white' }] },
];

describe('storyEffectState', () => {
  it('index 2 では 行0..2 の暗転とシルエットが続いている', () => {
    expect(storyEffectState(LINES, 2)).toEqual({ black: true, silhouette: true });
  });
  it('救護の行で暗転とシルエットが解ける', () => {
    expect(storyEffectState(LINES, 3)).toEqual({ black: false, silhouette: false });
  });
  it('演出の無い会話は何も出さない', () => {
    expect(storyEffectState([{ text: 'a' }], 0)).toEqual({ black: false, silhouette: false });
  });
});

describe('transientStoryEffects', () => {
  it('flash/tint だけを返し、reduced-motion では空', () => {
    expect(transientStoryEffects(LINES[3], false)).toEqual([{ kind: 'flash', color: 'white' }]);
    expect(transientStoryEffects(LINES[3], true)).toEqual([]);
  });
});

describe('絵の演出 (show / hide / shake。D-HOMURA-SHOW-001)', () => {
  const SHOW: DialogueLine[] = [
    { text: 'ごう……', effects: [{ kind: 'show', art: 'monster:x-rocket', motion: 'descend' }, { kind: 'shake' }] },
    { text: 'まだいる' },
    { text: 'とびさった', effects: [{ kind: 'show', art: 'monster:x-rocket', motion: 'fly-away' }] },
    { text: 'しずか' },
    { text: 'とり', effects: [{ kind: 'show', art: 'npc:homura-bird', motion: 'rise' }] },
    { text: 'きえた', effects: [{ kind: 'hide' }] },
  ];
  it('出した絵は次の行も残り、飛び去りはその行だけ、hide で消える', () => {
    expect(storyEffectState(SHOW, 1).shown).toEqual({ art: 'monster:x-rocket', motion: 'descend', at: 0 });
    expect(storyEffectState(SHOW, 2).shown).toEqual({ art: 'monster:x-rocket', motion: 'fly-away', at: 2 });
    expect(storyEffectState(SHOW, 3).shown).toBeUndefined();
    expect(storyEffectState(SHOW, 4).shown).toEqual({ art: 'npc:homura-bird', motion: 'rise', at: 4 });
    expect(storyEffectState(SHOW, 5).shown).toBeUndefined();
  });
  it('ゆれは一過性 (reduced-motion では出さない)', () => {
    expect(transientStoryEffects(SHOW[0], false)).toEqual([{ kind: 'shake' }]);
    expect(transientStoryEffects(SHOW[0], true)).toEqual([]);
  });
});
