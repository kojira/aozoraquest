/**
 * 温泉の鹿威し「カッポーン」(D-ONSEN-001)。ほかの効果音 (se.ts の ChipSong) では竹の響きも余韻も出せないので、
 * PCM を直接作る。ゲームも書き出した WAV も、この同じ関数の音。
 * - カッ: 竹が石に当たる音。高めの雑音と、すぐ消える固い響き。
 * - ポーン: 節で片側が閉じた竹筒の響き。奇数倍に近い響きだけが鳴るので、こもって中が空に聞こえる。
 * - 余韻: 湯気のこもる浴場。高い音ほど早く消える残響。
 */
import { CHIP_SAMPLE_RATE, type ChipPcm } from './chip-synth';

const LENGTH = 2.3;
/** カッ から ポーン まで (秒)。 */
export const SHISHIODOSHI_PON_AT = 0.085;
const PEAK = 0.4;
const REVERB_SECONDS = 2.4;
const REVERB_LEVEL = 0.42;
const REVERB_LOWPASS_HZ = 4200;
/** 互いに割り切れない遅れ (秒)。響きが一定の間隔でくり返して聞こえないように。 */
const REVERB_DELAYS = [0.0297, 0.0371, 0.0411, 0.0437, 0.0533, 0.0617];

/** [周波数 Hz, 大きさ, 消える速さ 秒] */
type Mode = readonly [number, number, number];
const KA_MODES: readonly Mode[] = [[1480, 0.5, 0.009], [2350, 0.45, 0.006], [3720, 0.3, 0.004]];
const PON_MODES: readonly Mode[] = [[292, 1, 0.16], [301, 0.3, 0.11], [862, 0.5, 0.085], [1418, 0.26, 0.045], [2010, 0.12, 0.02]];

/** 毎回同じ雑音 (-1〜1)。 */
function steadyNoise(): () => number {
  let s = 0x2f6e2b1;
  return () => {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    return (s >>> 0) / 0x80000000 - 1;
  };
}

function addModes(out: Float32Array, from: number, modes: readonly Mode[], attack: number, sr: number): void {
  for (const [hz, level, decay] of modes) {
    for (let i = from; i < out.length; i++) {
      const t = (i - from) / sr;
      if (t > decay * 9) break;
      out[i]! += level * Math.min(1, t / attack) * Math.exp(-t / decay) * Math.sin(2 * Math.PI * hz * t);
    }
  }
}

/** 雑音をひと吹き。lowHz〜highHz のあたりだけ残す。 */
function addNoise(out: Float32Array, from: number, level: number, decay: number, lowHz: number, highHz: number, sr: number): void {
  const noise = steadyNoise();
  const a = 1 - Math.exp(-2 * Math.PI * highHz / sr);
  const b = 1 - Math.exp(-2 * Math.PI * lowHz / sr);
  let high = 0;
  let low = 0;
  for (let i = from; i < Math.min(out.length, from + decay * 9 * sr); i++) {
    high += a * (noise() - high);
    low += b * (high - low);
    out[i]! += level * Math.exp(-(i - from) / sr / decay) * (high - low);
  }
}

/** 浴場の余韻: 遅れた音どうしを混ぜながら回す (回るたびに高い音から消える)。 */
function bathEcho(dry: Float32Array, sr: number): Float32Array {
  const out = new Float32Array(dry.length);
  const lines = REVERB_DELAYS.map((d) => ({ buf: new Float32Array(Math.round(d * sr)), at: 0, lp: 0, keep: 10 ** (-3 * d / REVERB_SECONDS) }));
  const soft = 1 - Math.exp(-2 * Math.PI * REVERB_LOWPASS_HZ / sr);
  for (let i = 0; i < dry.length; i++) {
    let sum = 0;
    for (const l of lines) { l.lp += soft * (l.buf[l.at]! - l.lp); sum += l.lp; }
    for (const l of lines) {
      l.buf[l.at] = dry[i]! + l.keep * (l.lp - (2 / lines.length) * sum);
      l.at = (l.at + 1) % l.buf.length;
    }
    out[i] = sum / Math.sqrt(lines.length);
  }
  return out;
}

export function renderShishiodoshi(sr: number = CHIP_SAMPLE_RATE): ChipPcm {
  const pcm = new Float32Array(Math.round(LENGTH * sr));
  const pon = Math.round(SHISHIODOSHI_PON_AT * sr);
  addNoise(pcm, 0, 1.6, 0.006, 1200, 6000, sr);
  addModes(pcm, 0, KA_MODES, 0.0004, sr);
  addNoise(pcm, pon, 1.1, 0.022, 250, 1400, sr);
  addModes(pcm, pon, PON_MODES, 0.004, sr);
  const echo = bathEcho(pcm, sr);
  let peak = 0;
  for (let i = 0; i < pcm.length; i++) {
    pcm[i]! += REVERB_LEVEL * echo[i]!;
    peak = Math.max(peak, Math.abs(pcm[i]!));
  }
  const fade = 0.25 * sr; // 終わりでプツッと切れないように
  for (let i = 0; i < pcm.length; i++) pcm[i]! *= (PEAK / peak) * Math.min(1, (pcm.length - 1 - i) / fade);
  return { pcm, sampleRate: sr, loopStart: null, loopEnd: null };
}
