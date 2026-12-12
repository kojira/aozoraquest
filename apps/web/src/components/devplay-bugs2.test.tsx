// @vitest-environment jsdom
/**
 * 通しプレイ D-DEVPLAY-004 の画面の不具合 (D-DEVPLAY-BUGS-002)。
 * - L-03: ♥2・♥3 になったとき、できるようになったことを 1 行。つよさの さくせん の欄は ♥2 まで空にしない。
 *         はじめての なかま のとき、ギルドで きずな の しくみを 1 回だけ話す
 * - L-08: ストーリーの戦いの前に、倒れた仲間がいたら「〇〇がたおれたままだ。このまま進む？」
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { setGameQuests, setNpcs, xpForAllyLevel, type NpcDef, type PartyRecruit, type RecruitCandidate } from '@aozoraquest/core';
import { bondUpLines } from '@/lib/bond-view';
import { downedBeforeBattleLine } from '@/lib/party-lines';
import { partyStatusTargets, StatusModal } from './status-modal';
import { GuildPartyModal, PARTY_LINES } from './guild-party-modal';
import type { ServerParty } from '@/lib/world-server';
import { guildQuests, rankState } from '@/lib/adventurer-rank-test-quests';

afterEach(() => { cleanup(); setGameQuests(null); setNpcs(null); });
const MIO: PartyRecruit = { id: 'g:m', name: 'ミオ', archetype: 'miko', star: 2, minLevel: 5, line: 'ミオです。', xp: xpForAllyLevel('miko', 5) };

describe('L-03 さくせん・めいれい を教える', () => {
  it('♥2・♥3 になったときだけ、できるようになったことを 1 行足す (♥1 は今までどおり)', () => {
    expect(bondUpLines([{ name: 'ミオ', hearts: 1 }])).toEqual(['ミオとの きずなが ふかまった！（♥♡♡）']);
    const two = bondUpLines([{ name: 'ミオ', hearts: 2 }]);
    expect(two[0]).toBe('ミオとの きずなが ふかまった！（♥♥♡）');
    expect(two[1]).toContain('ミオが、あなたの声に耳をかたむけるようになった');
    expect(two[1]).toContain('さくせん');
    const three = bondUpLines([{ name: 'ミオ', hearts: 3 }]);
    expect(three).toHaveLength(2);
    expect(three[1]).toContain('めいれいさせろ');
  });

  it('つよさの さくせん の欄は ♥2 まで「きずな♥2でえらべる」(空にしない)', async () => {
    const party: ServerParty = { ids: [MIO.id], members: [MIO], bond: { [MIO.id]: 30 } };
    render(<StatusModal allies={partyStatusTargets(party, 5)} onMode={async () => {}} onClose={() => {}} />);
    await act(async () => {});
    const dlg = screen.getByRole('dialog', { name: 'ミオの つよさ' });
    expect(dlg.textContent).toContain('さくせん');
    expect(dlg.textContent).toContain('きずな♥2でえらべる');
    expect(screen.queryByRole('radiogroup', { name: 'さくせん' })).toBeNull();
  });

  it('はじめての なかま を くわえたときだけ、ギルドで きずな の しくみを話す', async () => {
    const GUILD: NpcDef = { id: 'g', name: 'うけつけ', x: 1, y: 1, lines: ['やあ'], guildReception: true };
    const C = (slot: number, name: string): RecruitCandidate => ({ id: `g:d:g:0:${slot}`, name, archetype: 'warrior', star: 1, level: 5, minLevel: 5, line: `${name}です。` });
    setNpcs([GUILD]); setGameQuests(guildQuests(GUILD.id));
    const cands = { day: 'd', candidates: [C(0, 'カイト'), C(1, 'ハル')], power: 12, rerollPower: 5 };
    const save = vi.fn(async (ids: string[]) => ({ party: { ids, members: cands.candidates.filter((c) => ids.includes(c.id)).map((c) => ({ ...c, xp: xpForAllyLevel('warrior', 5) })) }, power: 12 }));
    render(<GuildPartyModal guild={GUILD} jobLevel={6} load={async () => ({ party: { ids: [] }, rank: rankState(3) })} save={save} candidates={async () => cands} reroll={vi.fn()} onClose={vi.fn()} />);
    await act(async () => {});
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /カイト.*くわえる/ })); });
    expect(document.body.textContent).toContain(PARTY_LINES.bondHint);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /ハル.*くわえる/ })); });
    expect(document.body.textContent).toContain(PARTY_LINES.joined('ハル'));
    expect(document.body.textContent).not.toContain(PARTY_LINES.bondHint);
  });
});

describe('L-08 倒れた仲間を連れてボスへ', () => {
  it('倒れた仲間の名前を並べて「このまま進む？」。いなければ null', () => {
    expect(downedBeforeBattleLine([])).toBeNull();
    expect(downedBeforeBattleLine(['ミオ'])).toBe('ミオがたおれたままだ。このまま進む？');
    expect(downedBeforeBattleLine(['ミオ', 'カイト'])).toBe('ミオと カイトがたおれたままだ。このまま進む？');
  });
});
