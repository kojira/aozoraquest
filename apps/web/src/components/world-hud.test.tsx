// @vitest-environment jsdom
/** 右上の現在地。見えない職のふつうのフィールドでは枠ごと出さない (意味のない「フィールド」を出さない)。 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { ADVENTURER_RANKS, favoredMonsterFor, playerCombatant, setGameQuests, setNpcs } from '@aozoraquest/core';
import { fieldMembers } from '@/lib/use-field-heal';
import type { ServerParty } from '@/lib/world-server';
import { hudRankLabel } from '@/lib/adventurer-rank-view';
import { guildQuests, rankState } from '@/lib/adventurer-rank-test-quests';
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

describe('WorldHud の冒険者ランク (D-RANK-001・D-RANK-002)', () => {
  afterEach(() => { setGameQuests(null); setNpcs(null); });
  const hud = (label: string) => {
    render(<WorldHud hp={10} maxHp={10} mp={5} maxMp={5} locationLabel={null} rankLabel={label} />);
    const text = document.querySelector('[data-hud-rank]')?.textContent;
    cleanup();
    return text;
  };
  it('HP/MP の下に いつも ランクと 依頼・勝ちの のこりを出す。両方そろえば つぎの報告で上がる。いちばん上なら のこりは出さない', () => {
    setNpcs([{ id: 'g', name: 'うけつけ', x: 1, y: 1, lines: ['やあ'], guildReception: true }]);
    setGameQuests(guildQuests('g'));
    const r2 = ADVENTURER_RANKS[1]!;
    expect(hud(hudRankLabel({}))).toBe(`ランク1・あと依頼${r2.guildQuests}・あと${r2.battleWins}勝`);
    expect(hud(hudRankLabel({ questsDone: rankState(2).questsDone.slice(1), battleWins: 0 }))).toBe(`ランク1・あと依頼1・あと${r2.battleWins}勝`);
    expect(hud(hudRankLabel({ questsDone: rankState(2).questsDone, battleWins: 0 }))).toBe(`ランク1・あと${r2.battleWins}勝`);
    expect(hud(hudRankLabel({ ...rankState(2), adventurerRank: 1 }))).toBe('ランク1・つぎの報告で↑');
    expect(hud(hudRankLabel(rankState(ADVENTURER_RANKS.length)))).toBe(`ランク${ADVENTURER_RANKS.length}`);
  });
});
