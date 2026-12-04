// @vitest-environment jsdom
/** 右上の現在地。見えない職のふつうのフィールドでは枠ごと出さない (意味のない「フィールド」を出さない)。 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { ADVENTURER_RANKS, favoredMonsterFor, playerCombatant, setGameQuests, setNpcs } from '@aozoraquest/core';
import { fieldMembers } from '@/lib/use-field-heal';
import type { ServerParty } from '@/lib/world-server';
import { hudRankLabel } from '@/lib/adventurer-rank-view';
import { guildQuests, rankDone } from '@/lib/adventurer-rank-test-quests';
import { fieldLocationLabel, seesFieldDanger } from '@/lib/world-view';
import { WorldHud } from './world-hud';

afterEach(cleanup);

const hudAt = (hero: string, forest: boolean) => {
  const label = fieldLocationLabel(3, forest, favoredMonsterFor(3, 0)?.name, seesFieldDanger(hero, { ids: [] }));
  render(<WorldHud hp={10} maxHp={10} mp={5} maxMp={5} locationLabel={label} />);
  return document.querySelector('[data-hud-location]');
};

describe('WorldHud 右上の現在地', () => {
  it('戦士が森以外のフィールドにいると 右上の枠を出さない', () => {
    expect(hudAt('warrior', false)).toBeNull();
    expect(document.body.textContent).not.toContain('フィールド');
  });

  it('戦士でも 森なら「深い森」を出す', () => {
    expect(hudAt('warrior', true)?.textContent).toBe('深い森');
  });

  it('賢者なら 危険度と よく出る敵を出す', () => {
    const name = favoredMonsterFor(3, 0)?.name;
    expect(name).toBeTruthy();
    expect(hudAt('sage', false)?.textContent).toBe(`危険 / ${name}`);
  });
});

describe('WorldHud の冒険者ランク (D-RANK-001)', () => {
  afterEach(() => { setGameQuests(null); setNpcs(null); });
  it('HP/MP の下に いつも「ランクN・あとM」を出す。いちばん上なら あと は出さない', () => {
    setNpcs([{ id: 'g', name: 'うけつけ', x: 1, y: 1, lines: ['やあ'], guildReception: true }]);
    setGameQuests(guildQuests('g'));
    render(<WorldHud hp={10} maxHp={10} mp={5} maxMp={5} locationLabel={null} rankLabel={hudRankLabel([])} />);
    expect(document.querySelector('[data-hud-rank]')?.textContent).toBe(`ランク1・あと${rankDone(2).length}`);
    cleanup();
    render(<WorldHud hp={10} maxHp={10} mp={5} maxMp={5} locationLabel={null} rankLabel={hudRankLabel(rankDone(ADVENTURER_RANKS.length))} />);
    expect(document.querySelector('[data-hud-rank]')?.textContent).toBe(`ランク${ADVENTURER_RANKS.length}`);
  });
});

describe('WorldHud の仲間の HP/MP (D-HUD-PARTY-001)', () => {
  const hero = playerCombatant('warrior', 5, 1, 'ゆうしゃ');
  const party: ServerParty = {
    ids: ['g:1', 'g:2', 'g:3'],
    members: [
      { id: 'g:1', name: 'ナツメ', archetype: 'miko', star: 2, minLevel: 1, line: 'よろしく。', xp: 0 },
      { id: 'g:2', name: 'カイト', archetype: 'warrior', star: 2, minLevel: 1, line: 'よろしく。', xp: 0 },
      { id: 'g:3', name: 'ソラ', archetype: 'sage', star: 2, minLevel: 1, line: 'よろしく。', xp: 0 },
    ],
    hp: { 'g:2': 2, 'g:3': 0 },
    mp: { 'g:1': 1 },
  };
  const allies = fieldMembers(hero, { archetype: 'warrior', level: 5 }, null, party).slice(1);
  const row = (id: string) => document.querySelector(`[data-hud-ally="${id}"]`);

  it('party の持ちこしと最大値から 1 人 1 行の数字を出す。バーは出さない', () => {
    render(<WorldHud hp={10} maxHp={10} mp={5} maxMp={5} locationLabel={null} allies={allies} />);
    const [natsume, kaito] = allies;
    expect(row('g:1')?.textContent).toBe(`ナツメHP ${natsume!.c.maxHp}/${natsume!.c.maxHp}MP 1/${natsume!.c.maxMp}`);
    expect(row('g:2')?.textContent).toBe(`カイトHP 2/${kaito!.c.maxHp}MP ${kaito!.c.mp}/${kaito!.c.maxMp}`);
    expect(document.querySelectorAll('[data-hud-ally]')).toHaveLength(3);
    expect(document.querySelector('[data-hud-allies] [data-hud-bar]')).toBeNull();
    expect(document.querySelectorAll('[data-hud-bar]')).toHaveLength(2); // 主人公の HP/MP だけ
  });

  it('HP が少ない仲間は 赤い数字。倒れた仲間は 数字のかわりに「たおれている」', () => {
    render(<WorldHud hp={10} maxHp={10} mp={5} maxMp={5} locationLabel={null} allies={allies} />);
    const hpOf = (id: string) => [...row(id)!.querySelectorAll('span')].find((s) => s.textContent?.startsWith('HP')) as HTMLElement | undefined;
    expect(hpOf('g:2')?.style.color).toBe('rgb(232, 86, 106)');
    expect(hpOf('g:1')?.style.color).toBe('rgb(255, 255, 255)');
    expect(row('g:3')?.querySelector('[data-hud-ally-down]')?.textContent).toBe('たおれている');
    expect(row('g:3')?.textContent).not.toContain('HP');
  });

  it('仲間がいない (allies 無し) ときは 仲間の枠を出さない', () => {
    render(<WorldHud hp={10} maxHp={10} mp={5} maxMp={5} locationLabel={null} />);
    expect(document.querySelector('[data-hud-allies]')).toBeNull();
  });
});
