import { BACKS, BANGS, type BackShape, type BangShape } from './hair-parts';
import { BROWS, EYES, HEADS, MOUTHS, type BrowShape, type EyeShape, type HeadShape, type MarkShape, type MouthShape } from './face-parts';

const SKIN = { fair: '#fde0c8', light: '#f8d0ab', warm: '#efbb8e', tan: '#d99c6c', deep: '#a9714c' } as const;
const HAIR = {
  black: '#4a4658', navy: '#4560a8', blue: '#3f83dc', sky: '#79c6ee', teal: '#36a3ab', green: '#3f9a5f', lime: '#a3c94f',
  gold: '#eebd4e', cream: '#f3dfb0', orange: '#ec8439', red: '#d8463f', wine: '#97405c', pink: '#f597b6', violet: '#9468cf',
  brown: '#93603d', silver: '#a3afc4', white: '#f2f3f8',
} as const;
const EYE = { brown: '#9c6238', amber: '#dd8f2c', gold: '#e0b32f', leaf: '#3f9d55', teal: '#23a095', sky: '#3a8fe0', ice: '#6fa9cc', violet: '#8a5fd6', rose: '#d6486a' } as const;

/** 1 人の見た目 (ジョブによらない)。 */
export interface FaceLook {
  head: HeadShape;
  skin: string;
  bang: BangShape;
  back: BackShape;
  hair: string;
  eyes: EyeShape;
  eye: string;
  brow: BrowShape;
  mouth: MouthShape;
  mark?: MarkShape | undefined;
}

type Row = readonly [HeadShape, keyof typeof SKIN, BangShape, BackShape, keyof typeof HAIR, EyeShape, keyof typeof EYE, BrowShape, MouthShape, MarkShape?];

/** ギルドの冒険者の名前 (core の RECRUIT_NAMES 全員) → 見た目。並びは 輪郭・肌・前髪・後ろ髪・髪の色・目・ひとみの色・眉・口・特徴。 */
export const NAME_ROWS: Readonly<Record<string, Row>> = {
  アオイ: ['oval', 'fair', 'straight', 'long', 'blue', 'lash', 'sky', 'arch', 'smile'],
  ハルト: ['strong', 'tan', 'spiky', 'short', 'brown', 'round', 'amber', 'bold', 'grin'],
  ミナト: ['oval', 'warm', 'side', 'short', 'navy', 'almond', 'sky', 'keen', 'smirk'],
  ユイ: ['round', 'fair', 'hime', 'bob', 'black', 'round', 'rose', 'soft', 'smile'],
  ソラ: ['round', 'light', 'messy', 'short', 'sky', 'round', 'sky', 'soft', 'open'],
  リン: ['sharp', 'fair', 'straight', 'pony', 'green', 'sharp', 'leaf', 'keen', 'firm'],
  カエデ: ['soft', 'warm', 'side', 'pony', 'orange', 'lash', 'leaf', 'arch', 'smile', 'freckles'],
  レン: ['sharp', 'light', 'cover', 'short', 'wine', 'sharp', 'rose', 'flat', 'smirk'],
  ツバサ: ['oval', 'light', 'messy', 'short', 'gold', 'round', 'sky', 'keen', 'smile'],
  ヒナタ: ['round', 'warm', 'curly', 'fluffy', 'orange', 'round', 'amber', 'soft', 'open', 'freckles'],
  サクラ: ['soft', 'fair', 'side', 'long', 'pink', 'droop', 'rose', 'soft', 'smile'],
  イブキ: ['strong', 'tan', 'up', 'wolf', 'silver', 'almond', 'leaf', 'bold', 'firm', 'scar'],
  コハク: ['oval', 'light', 'locks', 'wavy', 'gold', 'droop', 'amber', 'arch', 'calm'],
  シズク: ['soft', 'fair', 'cover', 'long', 'sky', 'droop', 'sky', 'worry', 'calm', 'mole'],
  ナギ: ['oval', 'light', 'center', 'short', 'teal', 'sleepy', 'teal', 'flat', 'calm'],
  ホタル: ['round', 'fair', 'straight', 'twin', 'lime', 'round', 'leaf', 'dot', 'cat'],
  アカネ: ['sharp', 'light', 'side', 'twin', 'red', 'almond', 'rose', 'keen', 'grin'],
  ユウマ: ['oval', 'warm', 'messy', 'short', 'blue', 'round', 'brown', 'soft', 'grin', 'tape'],
  スミレ: ['soft', 'fair', 'hime', 'long', 'violet', 'lash', 'violet', 'arch', 'smile'],
  トウヤ: ['sharp', 'light', 'center', 'wolf', 'navy', 'sharp', 'ice', 'flat', 'firm'],
  ミオリ: ['soft', 'warm', 'locks', 'braid', 'brown', 'smile', 'brown', 'soft', 'smile'],
  ケイタ: ['round', 'tan', 'crop', 'short', 'black', 'round', 'brown', 'bold', 'open'],
  ハヅキ: ['oval', 'light', 'side', 'bob', 'wine', 'droop', 'amber', 'soft', 'calm', 'mole'],
  セナ: ['sharp', 'fair', 'spiky', 'wolf', 'sky', 'almond', 'violet', 'keen', 'smirk'],
  ルカ: ['oval', 'deep', 'curly', 'fluffy', 'white', 'round', 'sky', 'arch', 'smile'],
  チヒロ: ['round', 'light', 'straight', 'bob', 'brown', 'round', 'leaf', 'soft', 'oh', 'glasses'],
  アサヒ: ['strong', 'warm', 'up', 'short', 'red', 'almond', 'amber', 'bold', 'grin'],
  ヨゾラ: ['sharp', 'light', 'hime', 'wavy', 'navy', 'lash', 'gold', 'arch', 'calm'],
  カナタ: ['oval', 'warm', 'messy', 'wolf', 'teal', 'droop', 'leaf', 'soft', 'smile'],
  モモ: ['round', 'fair', 'curly', 'buns', 'pink', 'round', 'rose', 'dot', 'open'],
  イオリ: ['sharp', 'fair', 'cover', 'long', 'black', 'sharp', 'violet', 'keen', 'calm'],
  ナツメ: ['soft', 'tan', 'center', 'braid', 'wine', 'almond', 'leaf', 'soft', 'smirk'],
  ヒイロ: ['strong', 'light', 'spiky', 'wolf', 'red', 'sharp', 'amber', 'bold', 'fang'],
  ツムギ: ['round', 'fair', 'curly', 'bob', 'cream', 'smile', 'brown', 'soft', 'smile', 'freckles'],
  リク: ['strong', 'deep', 'crop', 'short', 'brown', 'almond', 'leaf', 'bold', 'smile'],
  ユキノ: ['oval', 'fair', 'straight', 'long', 'white', 'lash', 'ice', 'arch', 'calm'],
  タケル: ['strong', 'tan', 'messy', 'wolf', 'black', 'almond', 'rose', 'bold', 'firm', 'tape'],
  マシロ: ['round', 'fair', 'locks', 'buns', 'white', 'round', 'rose', 'soft', 'smile'],
  サイ: ['sharp', 'deep', 'center', 'long', 'silver', 'sleepy', 'gold', 'flat', 'calm'],
  クレハ: ['sharp', 'light', 'hime', 'pony', 'red', 'lash', 'violet', 'keen', 'smirk', 'mole'],
  ハヤテ: ['sharp', 'tan', 'spiky', 'short', 'lime', 'sharp', 'leaf', 'keen', 'grin'],
  ミズキ: ['soft', 'fair', 'side', 'long', 'teal', 'lash', 'sky', 'arch', 'open'],
  オボロ: ['sharp', 'light', 'cover', 'wolf', 'silver', 'sharp', 'violet', 'flat', 'calm'],
  ノア: ['soft', 'deep', 'straight', 'bob', 'gold', 'droop', 'sky', 'soft', 'smile'],
  ヒバリ: ['round', 'warm', 'messy', 'twin', 'brown', 'round', 'amber', 'keen', 'open', 'freckles'],
  ケンジ: ['strong', 'warm', 'up', 'short', 'black', 'sharp', 'brown', 'bold', 'firm', 'glasses'],
  ウタ: ['round', 'light', 'center', 'buns', 'violet', 'smile', 'violet', 'soft', 'open'],
  シオン: ['oval', 'fair', 'cover', 'bob', 'violet', 'droop', 'violet', 'worry', 'smile'],
  エマ: ['oval', 'warm', 'locks', 'wavy', 'orange', 'round', 'leaf', 'arch', 'grin'],
  ゲンタ: ['strong', 'deep', 'curly', 'short', 'wine', 'round', 'amber', 'bold', 'grin', 'tape'],
  ヤマト: ['strong', 'light', 'center', 'pony', 'black', 'almond', 'amber', 'bold', 'smirk'],
  ミツキ: ['soft', 'light', 'side', 'buns', 'cream', 'almond', 'gold', 'arch', 'cat'],
  ロク: ['round', 'tan', 'messy', 'fluffy', 'silver', 'sleepy', 'brown', 'flat', 'oh'],
  フウカ: ['soft', 'fair', 'center', 'twin', 'lime', 'droop', 'leaf', 'worry', 'smile'],
  テツ: ['strong', 'tan', 'crop', 'wolf', 'silver', 'sharp', 'ice', 'bold', 'firm', 'beard'],
  アヤメ: ['sharp', 'fair', 'straight', 'pony', 'violet', 'sharp', 'violet', 'arch', 'firm'],
  ジン: ['sharp', 'deep', 'cover', 'wolf', 'white', 'sharp', 'amber', 'keen', 'smirk', 'scar'],
  カスミ: ['soft', 'fair', 'hime', 'long', 'cream', 'sleepy', 'violet', 'worry', 'calm'],
  ヨシノ: ['round', 'warm', 'hime', 'braid', 'pink', 'droop', 'leaf', 'soft', 'calm'],
  ライ: ['sharp', 'tan', 'spiky', 'wolf', 'gold', 'sharp', 'gold', 'keen', 'fang'],
  ナナミ: ['round', 'tan', 'side', 'wavy', 'sky', 'round', 'teal', 'soft', 'grin'],
  ダイチ: ['strong', 'deep', 'up', 'short', 'brown', 'smile', 'brown', 'bold', 'smile', 'beard'],
  ユズ: ['round', 'warm', 'side', 'bob', 'lime', 'almond', 'amber', 'dot', 'cat'],
  コウ: ['oval', 'light', 'spiky', 'short', 'navy', 'round', 'sky', 'soft', 'smile'],
  マドカ: ['soft', 'light', 'curly', 'wavy', 'wine', 'smile', 'rose', 'arch', 'smile', 'glasses'],
  トキ: ['soft', 'fair', 'center', 'braid', 'red', 'droop', 'ice', 'dot', 'calm'],
  イサナ: ['strong', 'tan', 'messy', 'pony', 'navy', 'almond', 'teal', 'keen', 'smirk'],
  ヒカル: ['oval', 'fair', 'center', 'short', 'gold', 'round', 'leaf', 'arch', 'open'],
  ススキ: ['oval', 'warm', 'cover', 'wavy', 'cream', 'sleepy', 'amber', 'flat', 'calm'],
  ワカバ: ['round', 'light', 'curly', 'short', 'green', 'round', 'leaf', 'soft', 'grin'],
  シノブ: ['sharp', 'fair', 'spiky', 'short', 'black', 'sharp', 'rose', 'flat', 'firm', 'mole'],
  タマキ: ['soft', 'tan', 'side', 'pony', 'cream', 'lash', 'teal', 'arch', 'smile'],
  ミハル: ['round', 'light', 'locks', 'bob', 'pink', 'smile', 'rose', 'soft', 'open'],
  ゼン: ['strong', 'warm', 'crop', 'short', 'white', 'smile', 'brown', 'flat', 'calm', 'beard'],
  カリン: ['sharp', 'tan', 'straight', 'twin', 'orange', 'lash', 'rose', 'keen', 'fang'],
  ショウ: ['oval', 'deep', 'up', 'short', 'blue', 'almond', 'gold', 'bold', 'grin'],
  ヒスイ: ['sharp', 'light', 'hime', 'long', 'green', 'droop', 'teal', 'flat', 'calm'],
  ムツキ: ['oval', 'fair', 'messy', 'bob', 'silver', 'round', 'ice', 'worry', 'oh'],
  アラタ: ['strong', 'tan', 'spiky', 'short', 'orange', 'almond', 'leaf', 'bold', 'grin'],
  キリ: ['oval', 'light', 'cover', 'short', 'teal', 'sleepy', 'ice', 'flat', 'firm', 'glasses'],
};

const look = ([head, skin, bang, back, hair, eyes, eye, brow, mouth, mark]: Row): FaceLook =>
  ({ head, skin: SKIN[skin], bang, back, hair: HAIR[hair], eyes, eye: EYE[eye], brow, mouth, mark });

/** 写真の無い主人公 (と、写真の無いほかの人) の顔。 */
const HERO = look(['oval', 'light', 'messy', 'short', 'brown', 'round', 'sky', 'soft', 'smile']);

/** 表に無い名前 (なじみ・ふだで付けた名前) は、文字から決まる組み合わせ。 */
function lookFromLetters(name: string): FaceLook {
  let h = 2166136261;
  const pick = <T extends string>(parts: Readonly<Record<T, unknown>>): T => {
    h = Math.imul(h ^ (h >>> 15), 16777619) >>> 0;
    const keys = Object.keys(parts) as T[];
    return keys[(h >>> 8) % keys.length]!;
  };
  for (const ch of name) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619) >>> 0;
  return look([pick(HEADS), pick(SKIN), pick(BANGS), pick(BACKS), pick(HAIR), pick(EYES), pick(EYE), pick(BROWS), pick(MOUTHS)]);
}

const cache = new Map<string, FaceLook>();
/** 名前 → 見た目。同じ名前はいつも同じ。名前が無ければ主人公の顔。 */
export function faceLookOf(name?: string): FaceLook {
  if (!name) return HERO;
  let found = cache.get(name);
  if (!found) {
    const row = Object.hasOwn(NAME_ROWS, name) ? NAME_ROWS[name] : undefined;
    found = row ? look(row) : lookFromLetters(name);
    cache.set(name, found);
  }
  return found;
}
