/**
 * **会話の演出** (D-STORY-007)。会話窓の行に付けて、地図枠に暗転・逆光シルエット・
 * 閃光・色かぶり・絵・ゆれを出す。web の冒頭とシナリオのお知らせが同じ型を使う。
 *
 * 色・種類は閉じた列挙 (任意色/任意画像は受け付けない)。シルエットは同梱の 1 枚だけ。
 * 絵 (show) はデータにある絵だけを指す: `monster:<id>` = モンスターの絵、`npc:<id>` = NPC の絵
 * (D-HOMURA-SHOW-001)。URL は書けない。
 */
export type StoryEffect =
  | { kind: 'fade'; to: 'black' | 'clear' }
  | { kind: 'silhouette'; show: boolean }
  | { kind: 'flash'; color: 'white' | 'red' }
  | { kind: 'tint'; color: 'red' }
  | { kind: 'show'; art: string; motion?: StoryShowMotion }
  | { kind: 'hide' }
  | { kind: 'shake' };

/** 絵の出し方。descend = 上から降りる、rise = 下から浮かぶ、appear = その場に出る、
 *  fly-away = 上へ飛び去って消える (尾を引く)。省略 = appear。 */
export const STORY_SHOW_MOTIONS = ['descend', 'rise', 'appear', 'fly-away'] as const;
export type StoryShowMotion = (typeof STORY_SHOW_MOTIONS)[number];

export const MAX_STORY_EFFECTS = 4;
/** show の絵の指し方。 */
export const STORY_ART_RE = /^(monster|npc):[a-z0-9][a-z0-9-]{0,63}$/;

export function isStoryEffect(v: unknown): v is StoryEffect {
  if (!v || typeof v !== 'object') return false;
  const e = v as Record<string, unknown>;
  const keys = Object.keys(e).length;
  switch (e.kind) {
    case 'fade': return keys === 2 && (e.to === 'black' || e.to === 'clear');
    case 'silhouette': return keys === 2 && typeof e.show === 'boolean';
    case 'flash': return keys === 2 && (e.color === 'white' || e.color === 'red');
    case 'tint': return keys === 2 && e.color === 'red';
    case 'show': return typeof e.art === 'string' && STORY_ART_RE.test(e.art)
      && (e.motion === undefined ? keys === 2 : keys === 3 && (STORY_SHOW_MOTIONS as readonly unknown[]).includes(e.motion));
    case 'hide': case 'shake': return keys === 1;
    default: return false;
  }
}

/** 演出の並びとして正しいか (配列・上限件数・各要素が列挙どおり)。 */
export function isStoryEffectList(v: unknown): v is StoryEffect[] {
  return Array.isArray(v) && v.length <= MAX_STORY_EFFECTS && v.every(isStoryEffect);
}
