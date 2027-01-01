/**
 * 変身した最後の敵の曲「ひびわれた かめん」(D-FINALE-FORM-001)。一周およそ 3 分。
 * ゆっくりした おどろおどろしい曲を軸に、テンポと調を変えながら 9 つの場面を通り、
 * 最後の 4 小節でテンポと音量を冒頭に合わせて戻る。
 */
import type { ChipSong } from './chip-synth';
import { parseMml } from './mml';

interface Section { /** 小節ごとのテンポ。最後の値が残りの小節に続く。 */ tempo: readonly number[]; pulse1: string; pulse2: string; triangle: string; noise: string }

/** 駆ける場面の太鼓: n 小節 + おかず 1 小節。 */
const RUN = (n: number) => `[k h16 h16 s h k16 k16 h s h]${n} k s16 s16 s k s16 s16 s16 s16 s s`;
/** 駆ける低音。 */
const GALLOP = (notes: readonly string[]) => notes.map((n) => `[${n} ${n.slice(2)}16 ${n.slice(2)}16]4`).join(' | ');

const SECTIONS: readonly Section[] = [
  // 1. 目ざめ (ホ短調): 鼓動と、遠くの鐘、うめくような声
  { tempo: [60],
    pulse1: '@2 v8 w2 %40 q8 r1 | r1 | o4 e2. f4 | e1 | g2. f+4 | f1 | b2 a+2 | a2 g+2',
    pulse2: '@0 v6 w0 %0 q3 [o5 e4 r8 b4 r8 a+8 r8]4 [o5 e4 r8 o6 c4 r8 o5 b8 r8]2 [o5 f4 r8 b4 r8 o6 d8 r8]2',
    triangle: 'v12 %10 q8 o2 e1 | e1 | e1 | e1 | c1 | o1 b1 | o2 f1 | o1 b1',
    noise: 'v10 [k16 k16 r8 r2.]8' },
  // 2. 仮面の行進 (ホ短調): 重い足どり
  { tempo: [72],
    pulse1: '@1 v11 w2 %1 q7 o4 e2 g4. f+8 | f2. e4 | e2 b4. a+8 | b1 | o5 c2 o4 b4. a8 | g2 f2 | e4 f4 g4 a+4 | b1',
    pulse2: '@2 v6 q4 l8 [o3 b o4 e]4 | [o4 c f]4 | [o3 b o4 e]4 | [o3 b o4 d+]4 | [o4 c e]4 | [o3 b o4 e]2 [o4 c f]2 | [o4 c+ e]4 | [o3 b o4 d+]4',
    triangle: 'v15 %0 q6 l4 o2 e e o1 b b | o2 f f c c | e e o1 b b | b b o2 d+ f+ | o1 a a o2 e e | e e f f | e f g a+ | o1 b b b b',
    noise: 'v10 l8 [k r s16 s16 k k r s r]7 k r s s k s16 s16 s16 s16 s' },
  // 3. こわれたオルゴール (ト短調へ)
  { tempo: [80],
    pulse1: '@0 v9 w4 %10 q8 r1 | r2 o4 b-2 | o5 d2. c+4 | c+1 | d2 o4 b-4 a4 | g-2. f4 | o5 e-2 o4 b4 a-4 | a2 f+2',
    pulse2: '@1 v7 q3 l16 [o5 g b- o6 d o5 b-]4 | [o5 g- b- o6 e- o5 b-]4 | [o5 g b- o6 d o5 b-]4 | [o5 g b- o6 c+ o5 b-]4 | [o5 g b- o6 d o5 b-]4 | [o5 g- b- o6 e- o5 b-]4 | [o5 a- b o6 e- o5 b]4 | [o5 f+ a o6 d o5 a]4',
    triangle: 'v13 %5 q8 o2 g1 | e-1 | g1 | c+1 | g1 | e-1 | a-1 | d1',
    noise: 'v5 [r4 h8 r8 r4 h16 h16 r8]8' },
  // 4. せりあがり: だんだん速く
  { tempo: [96, 112, 132, 152],
    pulse1: '@2 v11 w0 %0 q7 l4 o4 d d+ e f | f+ g g+ a | a+ b o5 c c+ | l8 d d+ e f f+ g a- b',
    pulse2: '@1 v6 q6 l16 [o4 d a-]8 | [o4 e a+]8 | [o4 f+ o5 c]8 | [o4 g b]8',
    triangle: 'v15 %0 q5 l8 o2 d d d d d+ d+ d+ d+ | e e e e f f f f | [f+]8 | [g]8',
    noise: 'v9 l8 [k s]8 [k s16 s16]4 [s16]16' },
  // 5. 青いつばさ (ハ短調): 激しく駆ける
  { tempo: [168],
    pulse1: `@1 v12 q7 l4 o5 c2. e- | d2 c o4 b | o5 c2 g2 | a-2 g f | e-2. d8 e-8 | f2 e- d | e- d c o4 b | o5 c1 |
      o5 g2. a-8 b-8 | a-2 g f | g2 o6 c2 | o5 b2 a- g | a-2. g8 f8 | g2 f e- | f e- d o4 b | o5 c2 o6 c2`,
    pulse2: `@0 v7 q6 l16 [o4 c e- g e-]4 | [o3 b o4 d g d]4 | [o4 c e- g e-]4 | [o3 a- o4 c e- c]4 | [o3 a- o4 c e- c]4 | [o3 a- o4 c f c]4 | [o3 b o4 d g d]4 | [o4 c e- g e-]4 |
      [o3 b- o4 e- g e-]4 | [o3 a- o4 c f c]4 | [o4 c e- g e-]4 | [o3 b o4 d g d]4 | [o3 a- o4 c e- c]4 | [o3 b- o4 e- g e-]4 | [o3 b o4 d g d]4 | [o4 c e- g e-]4`,
    triangle: `v15 q6 l8 ${GALLOP(['o2c', 'o1g', 'o2c', 'o1a-', 'o1a-', 'o2f', 'o1g', 'o2c', 'o2e-', 'o2f', 'o2c', 'o1g', 'o1a-', 'o2e-', 'o1g', 'o2c'])}`,
    noise: `v8 l8 ${RUN(7)} ${RUN(7)}` },
  // 6. あばれる仮面 (変ホ短調 → ホ短調へ半音上がる)
  { tempo: [176],
    pulse1: `@1 v12 q6 l8 o5 e- r e- g- f e- d e- | b- a b- g- f4 d4 | e- r e- g- b- a b- o6 d- | c- o5 b- a- g- f4 d4 |
      o6 e-4. d- c-4 o5 b-4 | a- b- b b- a-4 f4 | g- a- b- g- a- f d f | e-2 r4 b-4 |
      o6 e4. d c4 o5 b4 | a b o6 c o5 b a4 f+4 | g a b g a f+ d+ f+ | e e16 e16 e e f f f+ f+`,
    pulse2: `@0 v7 q6 l16 [o4 e- g- b- g-]4 | [o4 d f b- f]4 | [o4 e- g- b- g-]4 | [o4 d f b- f]4 | [o3 b o4 e- g- e-]4 | [o3 a- b o4 e- o3 b]4 | [o4 d f b- f]4 | [o4 e- g- b- g-]4 |
      [o4 c e g e]4 | [o3 a o4 c e c]4 | [o3 b o4 d+ f+ d+]4 | [o3 b o4 e g e]4`,
    triangle: `v15 q6 l8 ${GALLOP(['o2e-', 'o1b-', 'o2e-', 'o1b-', 'o1b', 'o1a-', 'o1b-', 'o2e-', 'o2c', 'o1a', 'o1b', 'o2e'])}`,
    noise: `v9 l8 ${RUN(7)} ${RUN(3)}` },
  // 7. くずれおちる: 急に遅く
  { tempo: [120, 90, 66, 50],
    pulse1: '@3 v11 w5 q8 ^-12 o5 b1 | ^-7 f1 | ^-5 o4 a+1 | ^0 v7 b1',
    pulse2: '@0 v7 q5 l16 [o5 b f]8 | l8 [o5 a+ e]4 | l4 o5 a d+ o4 g+ d | r1',
    triangle: 'v15 q8 o2 e1 | o1 a+1 | a1 | b1',
    noise: 'v10 l8 s s16 s16 s s k4 k4 | k4 r4 k4 r4 | k2 r2 | r1' },
  // 8. 仮面の下の声 (イ短調): ひとりきりの旋律
  { tempo: [60],
    pulse1: '@2 v9 w3 %8 q8 o5 e2 d4 c4 | c4. o4 b8 a2 | f2 a4 o5 d4 | o4 b2 g+2',
    pulse2: '@1 v5 w2 %20 q8 l2 o4 c o3 b | a o4 c | o3 a o4 f | e d',
    triangle: 'v10 %10 q8 o2 a1 | f1 | d1 | e1',
    noise: 'v9 r1 | r1 | [k16 k16 r8 r2.]2' },
  // 9. 仮面の王 (ホ短調): 行進の旋律が、大きくなって戻る
  { tempo: [76],
    pulse1: '@1 v13 w3 %1 q8 o5 e2 g4. f+8 | f2. e4 | e2 b4. a+8 | b1 | o6 c2 o5 b4. a8 | g2 f2 | e4 d+4 f+4 a4 | b2 ^-12 b2 ^0',
    pulse2: '@0 v8 w0 %0 q6 l16 [o4 e g b g]4 | [o4 f a o5 c o4 a]4 | [o4 e g b g]4 | [o3 b o4 d+ f+ d+]4 | [o4 c e a e]4 | [o4 e g b g]2 [o4 f a o5 c o4 a]2 | [o3 b o4 d+ a d+]4 | [o3 b o4 d+ f+ d+]4',
    triangle: 'v15 %0 q6 l8 [o2 e o3 e]4 | [o2 f o3 f]4 | [o2 e o3 e]4 | [o1 b o2 b]4 | [o1 a o2 a]4 | [o2 e o3 e]2 [o2 f o3 f]2 | [o1 b o2 b]4 | [o1 b o2 b]2 o1 b2',
    noise: 'v10 l8 [k h16 h16 s h k k16 k16 s s16 s16]7 k4 s4 s16 s16 s16 s16 s4' },
  // 10. 冒頭へのつなぎ: 行進がほどけて、1 と同じ鼓動・鐘・低音 (ホ) になる
  { tempo: [72, 66, 62, 60],
    pulse1: '@2 v10 w2 %20 q8 o5 e2 d2 | v8 o4 b2 a+2 | v6 g2 f2 | v5 e1',
    pulse2: '@0 v6 w0 %0 q6 l16 [o4 e g b g]2 l8 [o4 e b]2 | v5 q4 l4 o4 e b e a+ | v5 q3 [o5 e4 r8 b4 r8 a+8 r8]2',
    triangle: 'v14 %10 q8 o2 e1 | v13 e1 | v12 e1 | e1',
    noise: 'v10 l8 k16 k16 r k r k16 k16 r k r | [k16 k16 r8 r2.]3' },
];

const PARTS = ['pulse1', 'pulse2', 'triangle', 'noise'] as const;

function joinSections(id: string, sections: readonly Section[]): ChipSong {
  const tempos: [number, number][] = [];
  let beat = 0;
  for (const [i, s] of sections.entries()) {
    const lengths = PARTS.map((p) => parseMml(s[p]).beats);
    if (lengths.some((b) => Math.abs(b - lengths[0]!) > 1e-6)) throw new Error(`${id} の場面 ${i + 1}: 拍がそろわない (${lengths.join(', ')})`);
    s.tempo.forEach((bpm, bar) => tempos.push([beat + bar * 4, bpm]));
    beat += lengths[0]!;
  }
  const part = (p: (typeof PARTS)[number]) => `$ ${sections.map((s) => s[p]).join(' | ')}`;
  return { id, tempo: sections[0]!.tempo[0]!, tempos, pulse1: part('pulse1'), pulse2: part('pulse2'), triangle: part('triangle'), noise: part('noise') };
}

export const FINAL2: ChipSong = joinSections('final2', SECTIONS);
