/**
 * あおぞらワールドの BGM と効果音を鳴らす係 (D-SOUND-001)。
 * - 最初のタップ / キー入力より前は AudioContext を作らない・何も鳴らさない (ブラウザが音を止めるため)。
 *   installSoundUnlock() が最初の操作で 1 回だけ音を起こし、そのとき決まっている場面の曲を始める。
 * - BGM: 曲は鳴らす前に 1 回だけ PCM にし (chip-synth)、AudioBufferSourceNode の loop で継ぎ目なく回す。
 *   曲が替わるときは 0.3 秒で下げて次へ。声が話している間は BGM を下げる。
 * - 効果音: 初めて鳴らすときに PCM にして覚えておく。同じ音は 50ms 以内に重ねない。
 * - 画面が隠れたら止め (suspend)、見えたら続きから (resume)。iOS はタップの外の resume が効かず、
 *   割り込み (interrupted) でループの曲が終わることもある。なので止まったら次のタップで起こし直し、
 *   動き出したら曲が終わっていないか見て、終わっていれば始め直す (D-BGM-RESUME-001)。
 * つなぎ方: BGM → bgmBus → master、効果音 → seBus → master、声 → master (audio-context)。
 */
import { audioContext, existingAudioContext, isVoiceSpeaking, masterOutput, subscribeAudioState, subscribeVoiceSpeaking, unlockAudio } from '../audio/audio-context';
import { voicePlayer } from '../tts/voice-player';
import { renderSong, renderSongSteps, type ChipPcm, type ChipSong } from './chip-synth';
import { JINGLES, SONGS, type JingleId, type SongId } from './songs';
import { SE, type SeId } from './se';
import { renderShishiodoshi } from './shishiodoshi';
import { getSoundSettings, subscribeSoundSettings } from './sound-store';

const BGM_LEVEL = 0.5;
const SE_LEVEL = 0.8;
/** 声・ジングルのあいだの BGM (BGM_LEVEL に掛ける)。 */
const DUCK = 0.3;
const FADE_OUT = 0.3;
const DUCK_DOWN = 0.1;
const DUCK_UP = 0.4;
const SE_GAP_MS = 50;
/** ミュートボタンの印。このボタンへのタップでは、音を起こしても曲を始めない (押してすぐ鳴らないように)。 */
export const SOUND_MUTE_ATTR = 'data-sound-mute';

/** いま鳴っている曲 (と、戦闘から戻るとき用に 1 つ前) の PCM だけ覚える。ジングルは別。 */
const songCache = new Map<string, ChipPcm>();
/** ChipSong の効果音と、PCM を直接作る鹿威し (D-ONSEN-001)。 */
type PlayableSe = SeId | 'shishiodoshi';
const seCache = new Map<PlayableSe, ChipPcm>();
const seLastAt = new Map<PlayableSe, number>();
/** 鳴っている鹿威し。余韻が長いので、次を鳴らすときに止める。 */
let shishiodoshi: AudioBufferSourceNode | null = null;

let unlocked = false;
let scene: SongId | null = null;
/** 次に曲を替えるときの下げる・上げる秒数 (setScene の fade。変身の場面はゆっくり)。 */
let fade = { out: FADE_OUT, in: 0 };
let playing: { id: SongId; src: AudioBufferSourceNode; gain: GainNode } | null = null;
let bgmBus: GainNode | null = null;
let seBus: GainNode | null = null;
let jingles = 0;
/** 温泉の場面のあいだ、余韻が聞こえるよう BGM を消す (D-ONSEN-001)。 */
let quiet = false;

/** いまの BGM の大きさ。 */
const bgmLevel = () => (quiet ? 0 : BGM_LEVEL * (isVoiceSpeaking() || jingles > 0 ? DUCK : 1));

/** 裏で少しずつ作っている長い曲 (prepare)。 */
let preparing: { id: string; steps: ReturnType<typeof renderSongSteps> } | null = null;
const PREPARE_SLICE_MS = 6;

/** 作りかけの曲を最後まで作る (鳴らすときに間に合わなかったぶんだけ、ここで作る)。 */
function finishPreparing(id: string): ChipPcm | null {
  if (preparing?.id !== id) return null;
  const { steps } = preparing;
  preparing = null;
  for (;;) { const r = steps.next(); if (r.done) return r.value; }
}

function prepareSlice(job: NonNullable<typeof preparing>): void {
  if (preparing !== job) return;
  const until = performance.now() + PREPARE_SLICE_MS;
  do {
    const r = job.steps.next();
    if (r.done) { songCache.set(job.id, r.value); preparing = null; return; }
  } while (performance.now() < until);
  setTimeout(() => prepareSlice(job), 10);
}

function pcmOf(song: ChipSong, keep: 'song' | 'jingle'): ChipPcm {
  const hit = songCache.get(song.id);
  if (hit) { songCache.delete(song.id); songCache.set(song.id, hit); return hit; }
  const p = finishPreparing(song.id) ?? renderSong(song);
  songCache.set(song.id, p);
  if (keep === 'song') {
    const songs = [...songCache.keys()].filter((k) => !(JINGLES as readonly string[]).includes(k));
    if (songs.length > 2) songCache.delete(songs[0]!);
  }
  return p;
}

function buses(): { c: AudioContext; bgm: GainNode; se: GainNode } | null {
  const c = audioContext();
  const out = masterOutput();
  if (!c || !out) return null;
  if (!bgmBus) {
    bgmBus = c.createGain();
    bgmBus.gain.value = bgmLevel();
    bgmBus.connect(out);
    seBus = c.createGain();
    seBus.gain.value = SE_LEVEL;
    seBus.connect(out);
  }
  return { c, bgm: bgmBus, se: seBus! };
}

function source(c: AudioContext, p: ChipPcm): AudioBufferSourceNode {
  const buf = c.createBuffer(1, p.pcm.length, p.sampleRate);
  buf.copyToChannel(p.pcm as Float32Array<ArrayBuffer>, 0);
  const src = c.createBufferSource();
  src.buffer = buf;
  if (p.loopStart !== null && p.loopEnd !== null) {
    src.loop = true;
    src.loopStart = p.loopStart / p.sampleRate;
    src.loopEnd = p.loopEnd / p.sampleRate;
  }
  return src;
}

function canPlay(kind: 'bgm' | 'se'): boolean {
  const s = getSoundSettings();
  return unlocked && s[kind] && !s.muted;
}

function stopBgm(): void {
  const p = playing;
  playing = null;
  if (!p) return;
  const c = existingAudioContext();
  if (!c) return;
  const t = c.currentTime;
  p.gain.gain.cancelScheduledValues(t);
  p.gain.gain.setValueAtTime(p.gain.gain.value, t);
  p.gain.gain.linearRampToValueAtTime(0, t + fade.out);
  try { p.src.stop(t + fade.out); } catch { /* already stopped */ }
}

/** いまの場面と設定に合わせて BGM を始める・替える・止める。 */
function syncBgm(): void {
  const want = canPlay('bgm') ? scene : null;
  if (playing?.id === want) return;
  stopBgm();
  if (!want) return;
  const b = buses();
  if (!b) return;
  const src = source(b.c, pcmOf(SONGS[want], 'song'));
  const gain = b.c.createGain();
  src.connect(gain);
  gain.connect(b.bgm);
  if (fade.in > 0) {
    gain.gain.setValueAtTime(0, b.c.currentTime);
    gain.gain.linearRampToValueAtTime(1, b.c.currentTime + fade.in);
  }
  // 止めたのでなく終わった (iOS の割り込みなど) ら、次に合わせるときに始め直す
  src.onended = () => { if (playing?.src === src) playing = null; };
  src.start();
  playing = { id: want, src, gain };
}

function duckBgm(): void {
  if (!bgmBus) return;
  const c = existingAudioContext();
  if (!c) return;
  const level = bgmLevel();
  const t = c.currentTime;
  bgmBus.gain.cancelScheduledValues(t);
  bgmBus.gain.setValueAtTime(bgmBus.gain.value, t);
  bgmBus.gain.linearRampToValueAtTime(level, t + (level < BGM_LEVEL ? DUCK_DOWN : DUCK_UP));
}

export const soundPlayer = {
  /** 今の場面の曲 (null = 曲なし)。最初の操作の前に決めておけば、最初の操作で始まる。 */
  setScene(id: SongId | null, change: { out: number; in: number } = { out: FADE_OUT, in: 0 }): void {
    scene = id;
    fade = change;
    syncBgm();
    fade = { out: FADE_OUT, in: 0 };
  },
  /** このあと鳴らす長い曲を、画面を止めずに少しずつ作っておく。 */
  prepare(id: SongId): void {
    if (songCache.has(id) || preparing?.id === id) return;
    preparing = { id, steps: renderSongSteps(SONGS[id]) };
    prepareSlice(preparing);
  },
  /** 静かな場面のあいだ BGM を消す。false で戻す。 */
  quietBgm(on: boolean): void {
    quiet = on;
    duckBgm();
  },
  playSe(id: PlayableSe): void {
    if (!canPlay('se')) return;
    const now = performance.now();
    if (now - (seLastAt.get(id) ?? -Infinity) < SE_GAP_MS) return;
    seLastAt.set(id, now);
    const b = buses();
    if (!b) return;
    let p = seCache.get(id);
    if (!p) { p = id === 'shishiodoshi' ? renderShishiodoshi() : renderSong(SE[id]); seCache.set(id, p); }
    const src = source(b.c, p);
    src.connect(b.se);
    if (id === 'shishiodoshi') {
      shishiodoshi?.stop();
      shishiodoshi = src;
      src.onended = () => { if (shishiodoshi === src) shishiodoshi = null; };
    }
    src.start();
  },
  /** 短い曲 (レベルアップ・宿屋・負け)。BGM は止めずに下げ、終わったら戻す。BGM の設定に従う。 */
  playJingle(id: JingleId): void {
    if (!canPlay('bgm')) return;
    const b = buses();
    if (!b) return;
    const src = source(b.c, pcmOf(SONGS[id], 'jingle'));
    src.connect(b.se);
    jingles++;
    duckBgm();
    src.onended = () => { jingles = Math.max(0, jingles - 1); duckBgm(); };
    src.start();
  },
  /** ユーザーの操作の中から呼ぶ。音を起こして、いまの場面の曲を始める (止まっていた・終わっていた曲も戻す)。 */
  unlock(): void {
    unlockAudio();
    unlocked = true;
    syncBgm();
  },
  isUnlocked(): boolean { return unlocked; },
};

/**
 * 最初のタップ / キー入力で音を起こす。AudioContext が動き出すまで (iOS は pointerdown では起きないことがある)
 * 次の操作でも起こし直し、動いたら外す。ミュートボタンへのタップは、ボタン自身が起こす (押した瞬間に曲が鳴らないように)。
 * 画面が隠れたら止め、見えたら続きから。戻ったとき・割り込まれたとき (止まった・interrupted) は、
 * タップの外では起こせない (iOS) ので、また次の操作で起こすよう付け直す。動き出したら BGM を合わせる (D-BGM-RESUME-001)。
 * 設定が変わったら BGM を合わせる。戻り値で外す (ワールドを出るとき)。
 */
export function installSoundUnlock(): () => void {
  const events = ['pointerdown', 'pointerup', 'click', 'touchend', 'keydown'] as const;
  let armed = false;
  const removeGesture = () => {
    armed = false;
    for (const ev of events) window.removeEventListener(ev, onGesture, true);
  };
  const armGesture = () => {
    if (armed) return;
    armed = true;
    for (const ev of events) window.addEventListener(ev, onGesture, true);
  };
  function onGesture(e: Event): void {
    if (e.target instanceof Element && e.target.closest(`[${SOUND_MUTE_ATTR}]`)) return;
    soundPlayer.unlock();
    if (existingAudioContext()?.state === 'running') removeGesture();
  }
  if (!unlocked || existingAudioContext()?.state !== 'running') armGesture();
  const onVisibility = () => {
    const c = existingAudioContext();
    if (!c) return;
    if (document.visibilityState === 'hidden') {
      voicePlayer.stop();
      void c.suspend().catch(() => undefined);
    } else if (unlocked) {
      void c.resume().catch(() => undefined);
      if (c.state !== 'running') armGesture();
    }
  };
  document.addEventListener('visibilitychange', onVisibility);
  const offState = subscribeAudioState((state) => {
    if (state === 'running') {
      if (unlocked) removeGesture();
      syncBgm();
    } else if (unlocked && document.visibilityState !== 'hidden') armGesture();
  });
  const offSettings = subscribeSoundSettings(syncBgm);
  const offVoice = subscribeVoiceSpeaking(duckBgm);
  return () => {
    removeGesture();
    document.removeEventListener('visibilitychange', onVisibility);
    offState();
    offSettings();
    offVoice();
  };
}

export function resetSoundPlayerForTest(): void {
  unlocked = false;
  scene = null;
  playing = null;
  bgmBus = null;
  seBus = null;
  jingles = 0;
  quiet = false;
  shishiodoshi = null;
  songCache.clear();
  seCache.clear();
  seLastAt.clear();
}
