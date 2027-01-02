// @vitest-environment jsdom
/**
 * 温泉 (D-ONSEN-001): 「はい」→ 回復が確かになってから場面 → タップで上がる → 操作に戻る。
 * 鹿威しは湯でゆっくりしている時に 1 回で、BGM は上がったとき・途中で画面を離れたときに戻る。
 */
import { useRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Agent } from '@atproto/api';
import type { InteriorMap } from '@aozoraquest/core';

const rest = vi.hoisted(() => vi.fn());
const sound = vi.hoisted(() => ({ playSe: vi.fn(), playJingle: vi.fn(), quietBgm: vi.fn() }));
vi.mock('@/lib/world-server', async (orig) => ({ ...(await orig<typeof import('@/lib/world-server')>()), serverInnRest: rest }));
vi.mock('@/lib/sound/sound-player', () => ({ soundPlayer: sound }));

import type { FieldMember } from './field-skill-modal';
import { InnScene } from './onsen-scene';
import { useInnTalk } from '@/lib/use-inn-talk';
import type { ServerParty } from '@/lib/world-server';
import type { Vitals } from '@/lib/world-view';

const ONSEN: NonNullable<InteriorMap['inn']> = { x: 1, y: 1, price: 0, kind: 'onsen' };
const member = (id: string, hp: number) => ({ id, c: { name: id, hp, maxHp: 20, job: { archetype: 'warrior', level: 3 } } }) as unknown as FieldMember;
const MEMBERS = [member('hero', 5), member('g:a', 7), member('g:b', 0)];
const HURT: Vitals = { x: 1, y: 1, hp: 5, mp: 1, lastTown: null, regions: [], visitedTowns: [], gotStarterFeather: true };

let now: { talkOpen: () => boolean; busy: () => boolean; hp: () => number | null | undefined; party: () => ServerParty; fresh: () => boolean };
function World() {
  const wsRef = useRef<Vitals | null>(HURT);
  const moveBusyRef = useRef(false), fresh = useRef(false);
  const [party, setParty] = useState<ServerParty>({ ids: ['g:a', 'g:b'], hp: { 'g:a': 7, 'g:b': 0 } });
  const inn = useInnTalk({ agent: {} as Agent, moveBusyRef, tokenRef: { current: undefined }, wsRef, setWs: () => {}, setServerPower: () => {}, scheduleSave: () => {}, waitForFreshDirectionRef: fresh, setParty });
  now = { talkOpen: () => !!inn.innTalkRef.current, busy: () => moveBusyRef.current, hp: () => wsRef.current?.hp, party: () => party, fresh: () => fresh.current };
  return <><button onClick={() => inn.openInn(ONSEN)}>湯船へ</button>{inn.innTalk && <InnScene talk={inn.innTalk} busy={inn.innBusy} choices={inn.innChoices} members={MEMBERS} avatarUrl={null} onDone={inn.innDone} />}</>;
}
const reduceMotion = (on: boolean) => vi.stubGlobal('matchMedia', () => ({ matches: on }));
const scene = () => document.querySelector('[data-onsen-scene]');
const tap = () => fireEvent.click(screen.getByRole('dialog'));
const ask = () => { fireEvent.click(screen.getByText('湯船へ')); };
const yes = async () => { await act(async () => { fireEvent.click(screen.getByText('はい')); }); };
/** 湯につかっている間のセリフを読み終えるまで送る。 */
const readAll = () => { const said: string[] = []; for (let i = 0; i < 9 && screen.queryByRole('dialog'); i++) { said.push(document.querySelector('.aq-dialogue-pane')!.textContent ?? ''); tap(); } return said.join(''); };

describe('温泉の場面 (D-ONSEN-001)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    reduceMotion(true);
    render(<World />);
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.clearAllMocks(); rest.mockReset(); });

  it('はい → 場面 (倒れた仲間はいない) → 上がると操作に戻る。二重タップでも休むのは 1 回', async () => {
    let answer!: (v: unknown) => void;
    rest.mockReturnValue(new Promise((r) => { answer = r; }));
    ask();
    const button = screen.getByText('はい');
    await act(async () => { fireEvent.click(button); fireEvent.click(button); });
    expect(rest).toHaveBeenCalledTimes(1);
    expect(scene()).toBeNull(); // 返事を待つ間は、まだ場面を出さない
    expect(now.busy()).toBe(true);
    await act(async () => answer({ inn: { paid: 0, power: 4, rested: true }, downed: { count: 1 } }));
    expect(document.querySelectorAll('[data-onsen-bather]')).toHaveLength(2);
    expect(now.hp()).toBeNull();
    expect(now.party().hp).toEqual({ 'g:b': 0 });
    const said = readAll();
    expect(said).toContain('HPとMPが全回復した！');
    expect(said).toContain('ほこら');
    expect(now.talkOpen()).toBe(true); // 湯気が引くまでは歩けない
    act(() => { vi.runAllTimers(); });
    expect(scene()).toBeNull();
    expect([now.talkOpen(), now.busy(), now.fresh()]).toEqual([false, false, true]);
    expect(sound.playJingle).not.toHaveBeenCalled();
    expect(sound.quietBgm.mock.calls).toEqual([[true], [false]]);
  });

  it.each([['ふつう', false], ['動きを減らす設定', true]])('鹿威しは場面が出た直後には鳴らず、3.5 秒で 1 回だけ鳴る (%s)', async (_name, still) => {
    rest.mockResolvedValue({ inn: { paid: 0, power: 4, rested: true } });
    ask(); reduceMotion(still); await yes();
    act(() => { vi.advanceTimersByTime(3499); });
    expect(sound.playSe).not.toHaveBeenCalledWith('shishiodoshi');
    expect(sound.quietBgm.mock.calls).toEqual([[true]]); // 鳴るまでも静か
    act(() => { vi.advanceTimersByTime(1); });
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(sound.playSe.mock.calls.filter(([id]) => id === 'shishiodoshi')).toHaveLength(1);
    readAll();
    act(() => { vi.advanceTimersByTime(1200); });
    expect([scene(), now.talkOpen(), now.busy()]).toEqual([null, false, false]);
    expect(sound.quietBgm).toHaveBeenLastCalledWith(false);
  });

  it('鳴る前に上がったら、湯気が引くあいだに 3.5 秒を過ぎても鳴らない', async () => {
    rest.mockResolvedValue({ inn: { paid: 0, power: 4, rested: true } });
    ask(); reduceMotion(false); await yes();
    act(() => { vi.advanceTimersByTime(3000); });
    readAll();
    act(() => { vi.advanceTimersByTime(1000); });
    expect(scene()).not.toBeNull(); // 湯気が引いている途中
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(scene()).toBeNull();
    expect(sound.playSe).not.toHaveBeenCalledWith('shishiodoshi');
    expect(sound.quietBgm).toHaveBeenLastCalledWith(false);
  });

  it.each([['動きを減らす設定ではすぐ', true, 0], ['ふつうは湯気の 1200ms を待って', false, 1200]])('上がると、%s閉じる', async (_name, still, ms) => {
    rest.mockResolvedValue({ inn: { paid: 0, power: 4, rested: true } });
    ask(); reduceMotion(still); await yes();
    readAll();
    if (ms > 0) act(() => { vi.advanceTimersByTime(ms - 1); });
    expect([scene() !== null, now.talkOpen()]).toEqual([true, true]);
    act(() => { vi.advanceTimersByTime(ms > 0 ? 1 : 0); });
    expect([scene(), now.talkOpen()]).toEqual([null, false]);
  });

  it('回復した応答が届かず入り直すと (サーバーでは満タン)、表示も満タンに合わせる。倒れた仲間はそのまま。回復したとは言わない', async () => {
    rest.mockRejectedValueOnce(new Error('offline'));
    ask(); await yes(); readAll();
    expect(now.hp()).toBe(5);
    rest.mockResolvedValue({ inn: { paid: 0, power: 4, rested: false } });
    ask(); await yes();
    expect(scene()).not.toBeNull();
    expect(readAll()).not.toContain('全回復');
    expect(now.hp()).toBeNull();
    expect(now.party().hp).toEqual({ 'g:b': 0 });
  });

  it('通信に失敗したら場面も音も出さず、読み終えたら操作に戻る', async () => {
    rest.mockRejectedValue(new Error('offline'));
    ask(); await yes();
    expect(scene()).toBeNull();
    expect(readAll()).toContain('通信に失敗した');
    expect([now.talkOpen(), now.busy()]).toEqual([false, false]);
    expect(sound.quietBgm).not.toHaveBeenCalled();
    expect(sound.playSe).not.toHaveBeenCalledWith('shishiodoshi');
  });

  it('場面の途中で画面を離れても BGM を戻す', async () => {
    rest.mockResolvedValue({ inn: { paid: 0, power: 4, rested: true } });
    ask(); await yes();
    cleanup();
    expect(sound.quietBgm).toHaveBeenLastCalledWith(false);
  });
});
