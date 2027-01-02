// @vitest-environment jsdom
/** D-SOUND-001: はじめから ON・最初の操作まで鳴らない・ミュートで BGM/効果音/声のすべてが止まる。 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeAudioContext } from './fake-audio-context.test-helper';
import { existingAudioContext, resetAudioContextForTest } from '../audio/audio-context';
import { getSoundSettings, resetSoundSettingsForTest, setSoundSetting } from './sound-store';
import { installSoundUnlock, resetSoundPlayerForTest, soundPlayer, SOUND_MUTE_ATTR } from './sound-player';
import { voicePlayer } from '../tts/voice-player';
import { createElement } from 'react';
import { fireEvent, render } from '@testing-library/react';
import { SoundMuteButton } from '@/components/sound/sound-mute-button';
import { SoundSettings } from '@/components/sound/sound-settings';

let fake: ReturnType<typeof installFakeAudioContext>;
let uninstall: () => void;
beforeEach(() => {
  localStorage.clear();
  resetSoundSettingsForTest();
  resetAudioContextForTest();
  resetSoundPlayerForTest();
  fake = installFakeAudioContext();
  uninstall = installSoundUnlock();
});
afterEach(() => { uninstall(); vi.unstubAllGlobals(); });

const tap = (target: EventTarget = document.body) => target.dispatchEvent(new Event('pointerdown', { bubbles: true }));
const loops = () => fake.sounds().filter((n) => n.loop);
const voiceAudio = { pcm: new Float32Array(400), sampleRate: 32000 };

describe('BGM と効果音 (D-SOUND-001)', () => {
  it('はじめから BGM も効果音も ON で、ミュートではない', () => {
    expect(getSoundSettings()).toEqual({ bgm: true, se: true, muted: false });
  });

  it('最初のタップより前は AudioContext を作らず何も鳴らさない。タップで場面の曲が始まる', () => {
    soundPlayer.setScene('field');
    soundPlayer.playSe('select');
    soundPlayer.playJingle('levelup');
    expect(fake.made).toHaveLength(0);
    tap();
    expect(fake.made).toHaveLength(1);
    expect(fake.ctx()!.resume).toHaveBeenCalled();
    expect(loops()).toHaveLength(1);
    expect(fake.audibleGain(loops()[0]!)).toBeGreaterThan(0);
  });

  it('キー入力でも起きる。ミュートボタンへのタップでは曲を始めない', () => {
    soundPlayer.setScene('field');
    const btn = document.createElement('button');
    btn.setAttribute(SOUND_MUTE_ATTR, '');
    document.body.append(btn);
    tap(btn);
    expect(fake.made).toHaveLength(0);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
    expect(loops()).toHaveLength(1);
    btn.remove();
  });

  it('戦闘で battle に替わり、前の曲は止まる。終わると field を頭から', () => {
    soundPlayer.setScene('field');
    tap();
    const field = loops()[0]!;
    soundPlayer.setScene('battle');
    expect(field.stopped).toBe(true);
    expect(loops()).toHaveLength(2);
    soundPlayer.setScene('field');
    expect(loops()).toHaveLength(3);
    expect(loops()[1]!.stopped).toBe(true);
  });

  it('先に少しずつ作った曲も、作りかけで鳴らす曲も、ふつうに始まる', () => {
    tap();
    soundPlayer.prepare('final2');
    soundPlayer.setScene('final2', { out: 1, in: 1 });
    expect(loops()).toHaveLength(1);
    expect(loops()[0]!.stopped).toBe(false);
  });

  it('効果音が鳴る。同じ効果音は 50ms 以内に重ねない', () => {
    tap();
    soundPlayer.playSe('confirm');
    soundPlayer.playSe('confirm');
    expect(fake.sounds()).toHaveLength(1);
    expect(fake.audibleGain(fake.sounds()[0]!)).toBeGreaterThan(0);
  });

  it('温泉 (D-ONSEN-001): 鹿威しは続けて入っても重ならない。BGM は場面のあいだだけ下がり、声が終わっても戻らず、上がると戻る', () => {
    soundPlayer.setScene('field');
    tap();
    const bgm = loops()[0]!;
    const before = fake.audibleGain(bgm);
    soundPlayer.quietBgm(true);
    expect(fake.audibleGain(bgm)).toBeLessThan(before * 0.2);
    soundPlayer.playSe('shishiodoshi');
    soundPlayer.playSe('shishiodoshi'); // 開発時の二重 mount
    const shots = () => fake.sounds().filter((n) => !n.loop);
    const ringing = () => shots().filter((n) => !n.stopped);
    expect(ringing()).toHaveLength(1);
    const first = ringing()[0]!;
    const later = performance.now() + 1000; // 余韻のうちに入り直した
    vi.spyOn(performance, 'now').mockReturnValue(later);
    soundPlayer.playSe('shishiodoshi');
    vi.mocked(performance.now).mockRestore();
    expect(first.stopped).toBe(true);
    expect(ringing()).toHaveLength(1);
    soundPlayer.playJingle('levelup');
    shots().at(-1)!.onended?.();
    expect(fake.audibleGain(bgm)).toBeLessThan(before * 0.2);
    soundPlayer.quietBgm(false);
    expect(fake.audibleGain(bgm)).toBeCloseTo(before);
  });

  it.each(['se', 'muted'] as const)('温泉 (D-ONSEN-001): 鹿威しも音の設定を守る (%s)', (key) => {
    tap();
    setSoundSetting(key, key === 'muted');
    soundPlayer.playSe('shishiodoshi');
    expect(fake.sounds()).toHaveLength(0);
    setSoundSetting(key, key !== 'muted');
    soundPlayer.playSe('shishiodoshi');
    expect(fake.sounds()).toHaveLength(1);
  });

  it('ミュートすると BGM・効果音・声のどれも聞こえない。声の設定は変えない。外すと戻る', () => {
    localStorage.setItem('aozoraquest:voice', 'on');
    soundPlayer.setScene('field');
    tap();
    const bgm = loops()[0]!;
    setSoundSetting('muted', true);
    expect(fake.audibleGain(bgm)).toBe(0);
    const before = fake.sounds().length;
    soundPlayer.playSe('hit');
    expect(fake.sounds()).toHaveLength(before);
    voicePlayer.play(voiceAudio);
    const voice = fake.sounds().at(-1)!;
    expect(voice.buffer!.length).toBe(400);
    expect(fake.audibleGain(voice)).toBe(0);
    expect(localStorage.getItem('aozoraquest:voice')).toBe('on');
    expect(localStorage.getItem('aozoraquest:mute')).toBe('on');
    setSoundSetting('muted', false);
    expect(fake.audibleGain(voice)).toBeGreaterThan(0);
    expect(loops().some((n) => !n.stopped && fake.audibleGain(n) > 0)).toBe(true);
  });

  it('設定で BGM だけ OFF にすると曲は止まり効果音は鳴る。リロードしても覚えている', () => {
    soundPlayer.setScene('field');
    tap();
    setSoundSetting('bgm', false);
    expect(loops()[0]!.stopped).toBe(true);
    soundPlayer.playSe('select');
    expect(fake.sounds().filter((n) => !n.loop)).toHaveLength(1);
    resetSoundSettingsForTest();
    expect(getSoundSettings()).toEqual({ bgm: false, se: true, muted: false });
  });

  it('声が話している間は BGM が下がり、終わると戻る', () => {
    soundPlayer.setScene('field');
    tap();
    const bgm = loops()[0]!;
    const full = fake.audibleGain(bgm);
    voicePlayer.play(voiceAudio);
    expect(fake.audibleGain(bgm)).toBeLessThan(full);
    voicePlayer.stop();
    expect(fake.audibleGain(bgm)).toBeCloseTo(full);
  });

  it('画面を隠すと止まり、戻ると続きから鳴る', () => {
    soundPlayer.setScene('field');
    tap();
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(fake.ctx()!.suspend).toHaveBeenCalled();
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    fake.ctx()!.resume.mockClear();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(fake.ctx()!.resume).toHaveBeenCalled();
    expect(loops()).toHaveLength(1); // 同じ曲のまま (頭から作り直さない)
  });
});

describe('バックグラウンドから戻っても BGM が鳴る (D-BGM-RESUME-001)', () => {
  // iOS Safari のように、resume() はタップの中でしか効かない偽物にする
  beforeEach(() => {
    uninstall();
    vi.unstubAllGlobals();
    resetAudioContextForTest();
    resetSoundPlayerForTest();
    fake = installFakeAudioContext({ resumeNeedsGesture: true });
    uninstall = installSoundUnlock();
  });
  const userTap = (target: EventTarget = document.body) => fake.gesture(() => tap(target));
  const setVisible = (v: 'hidden' | 'visible') => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
    document.dispatchEvent(new Event('visibilitychange'));
  };
  afterEach(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); });

  it('隠す→戻す のあと (タップの外の resume は効かない)、次のタップで音が起き、BGM が鳴りつづける', () => {
    soundPlayer.setScene('field');
    userTap();
    expect(fake.ctx()!.state).toBe('running');
    setVisible('hidden');
    setVisible('visible');
    expect(fake.ctx()!.state).toBe('suspended');
    userTap();
    expect(fake.ctx()!.state).toBe('running');
    expect(fake.liveLoops()).toHaveLength(1);
  });

  it('iOS が割り込んで (interrupted) 曲が終わっても、戻ってからのタップで場面の曲を始め直す', () => {
    soundPlayer.setScene('field');
    userTap();
    setVisible('hidden');
    fake.interrupt();
    setVisible('visible');
    expect(fake.liveLoops()).toHaveLength(0);
    userTap();
    expect(fake.ctx()!.state).toBe('running');
    expect(fake.liveLoops()).toHaveLength(1);
    expect(fake.audibleGain(fake.liveLoops()[0]!)).toBeGreaterThan(0);
  });

  it('見えたまま割り込まれても (電話・Siri など)、次のタップで起きて曲を始め直す', () => {
    soundPlayer.setScene('field');
    userTap();
    fake.interrupt();
    userTap();
    expect(fake.ctx()!.state).toBe('running');
    expect(fake.liveLoops()).toHaveLength(1);
  });

  it('曲が終わってしまっていたら、次に合わせるとき (同じ場面でも) 始め直す', () => {
    soundPlayer.setScene('field');
    userTap();
    fake.interrupt();
    fake.ctx()!.state = 'running';
    soundPlayer.setScene('field');
    expect(fake.liveLoops()).toHaveLength(1);
  });

  it('戻ったあと 🔊/🔇 を押すと (ミュートにするタップでも) 音が起き、ミュートを外すと曲が戻る', () => {
    soundPlayer.setScene('field');
    userTap();
    setVisible('hidden');
    fake.interrupt();
    setVisible('visible');
    const view = render(createElement(SoundMuteButton));
    const btn = view.getByRole('button');
    fake.gesture(() => { fireEvent.pointerDown(btn); fireEvent.click(btn); });
    expect(getSoundSettings().muted).toBe(true);
    expect(fake.ctx()!.state).toBe('running');
    expect(fake.liveLoops().filter((n) => fake.audibleGain(n) > 0)).toHaveLength(0); // ミュートにするタップでは鳴らさない
    fake.gesture(() => { fireEvent.pointerDown(btn); fireEvent.click(btn); });
    expect(fake.liveLoops()).toHaveLength(1);
    expect(fake.audibleGain(fake.liveLoops()[0]!)).toBeGreaterThan(0);
    view.unmount();
  });

  it('戻ったあと 設定の BGM を OFF→ON にすると曲が戻る', () => {
    soundPlayer.setScene('field');
    userTap();
    setVisible('hidden');
    fake.interrupt();
    setVisible('visible');
    const view = render(createElement(SoundSettings));
    const bgmButton = () => view.getAllByRole('button')[0]!;
    fake.gesture(() => { fireEvent.click(bgmButton()); });
    expect(getSoundSettings().bgm).toBe(false);
    fake.gesture(() => { fireEvent.click(bgmButton()); });
    expect(getSoundSettings().bgm).toBe(true);
    expect(fake.ctx()!.state).toBe('running');
    expect(fake.liveLoops()).toHaveLength(1);
    view.unmount();
  });

  it('戻ってからのタップのあと、Blueskyちゃんの声も鳴る (同じ AudioContext)', () => {
    localStorage.setItem('aozoraquest:voice', 'on');
    soundPlayer.setScene('field');
    userTap();
    setVisible('hidden');
    fake.interrupt();
    setVisible('visible');
    userTap();
    voicePlayer.play(voiceAudio);
    const voice = fake.sounds().at(-1)!;
    expect(voice.buffer!.length).toBe(400);
    expect(existingAudioContext()!.state).toBe('running');
    expect(fake.audibleGain(voice)).toBeGreaterThan(0);
  });
});
