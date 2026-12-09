import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MONSTERS, setGameQuests, setInteriors, setNpcs, type GameQuestDef } from '@aozoraquest/core';
import {
  guildQuestDetailLines,
  questAcceptChoices,
  questAfterBattle,
  questLogEntries,
  questTermsLine,
  questChoiceTitle,
  questOfferLines,
  questStateOf,
  QUEST_ASK,
} from './game-quest';

const MON = MONSTERS[0]!;
const Q1: GameQuestDef = { id: 'q1', title: 'スライム たいじ', npcId: 'n1', intro: ['たのむ'], done: ['ありがとう'], objective: { kind: 'defeat', monsterId: MON.id, count: 3 } };
const Q2: GameQuestDef = { id: 'q2', title: 'くすり あつめ', npcId: 'n2', intro: ['やくそうを'], done: ['たすかった'], objective: { kind: 'collect', itemId: 'herb', count: 2 } };

beforeEach(() => {
  setNpcs([
    { id: 'n1', name: 'そんちょう', x: 1, y: 1, lines: ['やあ'] },
    { id: 'n2', name: 'むらびと', x: 2, y: 1, lines: ['やあ'] },
  ]);
  setGameQuests([Q1, Q2]);
  setInteriors([{ id: 'village', name: 'ふたばの村', size: 4, tiles: new Uint8Array(16) }], []);
});
afterEach(() => {
  setInteriors(null, null);
  setGameQuests(null);
  setNpcs(null);
});

describe('multi-active server mirror and shared materials', () => {
  const activeQuests = [{ id: 'q1', progress: 2 }, { id: 'q2', progress: 0 }];
  it('replaces full snapshots, distinguishes empty from missing turn snapshots', () => {
    const st = questStateOf({ activeQuests, questsDone: ['q0'], battleWins: 3, adventurerRank: 2 });
    expect(st).toEqual({ activeQuests, done: ['q0'], battleWins: 3, adventurerRank: 2 });
    expect(questAfterBattle(st, undefined)).toBe(st);
    expect(questAfterBattle(st, [], ['q0', 'q1'])).toEqual({ activeQuests: [], done: ['q0', 'q1'], battleWins: 3, adventurerRank: 2 });
    // 決着で勝った回数は写すが、ランクは そのまま (上がるのは ギルドの報告だけ。D-RANK-002)。
    expect(questAfterBattle(st, [], ['q0'], 4)).toEqual({ activeQuests: [], done: ['q0'], battleWins: 4, adventurerRank: 2 });
    expect(questStateOf({})).toEqual({ activeQuests: [], done: [], battleWins: 0, adventurerRank: 1 });
  });
  it('quest log entries: guild/personal sections, giver with place, shared inventory, unknown IDs', () => {
    setNpcs([
      { id: 'n1', name: 'そんちょう', x: 1, y: 1, lines: ['やあ'], mapId: 'village' },
      { id: 'n2', name: 'うけつけ', x: 2, y: 1, lines: ['やあ'], mapId: 'village', guildReception: true },
    ]);
    setGameQuests([Q1, Q2, { ...Q2, id: 'q3' }]);
    const st = { activeQuests: [...activeQuests, { id: 'q3', progress: 0 }, { id: 'gone', progress: 9 }], done: ['q0'] };
    const e = questLogEntries(st, { herb: 2 });
    expect(e.map(x => [x.id, x.section, x.ready])).toEqual([['q1', 'personal', false], ['q2', 'guild', true], ['q3', 'guild', true], ['gone', 'personal', false]]);
    expect(e[0]).toMatchObject({ title: 'スライム たいじ', giver: '依頼: そんちょう（ふたばの村）', progress: expect.stringContaining('(2/3)'), detail: questTermsLine(Q1) });
    expect(e[1]).toMatchObject({ giver: '依頼: うけつけ（ふたばの村 ギルド）', progress: 'やくそうを2こ (2/2)' });
    expect(questLogEntries(st, {})[1]!.ready).toBe(false);
    expect(e[3]).toEqual({ id: 'gone', section: 'personal', title: '依頼情報を確認できません（gone）', ready: false });
  });
  it('disambiguates identical titles and objectives by ID for both choice entry points', () => {
    const other = { ...Q2, id: 'q3' };
    expect(questChoiceTitle(Q2, [Q2, other])).toContain('（q2）');
    expect(questChoiceTitle(other, [Q2, other])).toContain('（q3）');
    expect(questChoiceTitle(Q1, [Q1, Q2])).toBe(Q1.title);
  });
});

describe('依頼のセリフ', () => {
  it('未受注: intro のあとに「うけますか？」', () => {
    expect(questOfferLines(Q1)).toEqual(['たのむ', QUEST_ASK]);
  });

  it('questAcceptChoices: はい は questId 付きで onYes、いいえ は何もしない。questId 無しなら選択肢なし', () => {
    const onYes = vi.fn();
    const choices = questAcceptChoices('q1', onYes)!;
    expect(choices.map((c) => c.label)).toEqual(['はい', 'いいえ']);
    choices[1]!.onSelect();
    expect(onYes).not.toHaveBeenCalled();
    choices[0]!.onSelect();
    expect(onYes).toHaveBeenCalledWith('q1');
    expect(questAcceptChoices(undefined, onYes)).toBeUndefined();
  });
});


it('ギルド詳細は共有データの おねがい/ごほうび を使い、受注前に とどけた物を ひきとると明示する', () => {
  const q = { ...Q2, reward: { itemId: 'herb', count: 7, power: 11 } };
  const lines = guildQuestDetailLines(q).join('\n');
  expect(lines).toContain('くすり あつめ');
  expect(lines).toContain('ごほうび: やくそう ×7 と あおぞらパワー11。');
  expect(lines).toContain('とどけた やくそう 2こは ひきとるよ（いま持っている分も つかえる）。');
});

it('おねがい/ごほうび の行はギルド詳細と「クエスト」窓で同じ', () => {
  const q = { ...Q1, reward: { power: 3 } };
  expect(questTermsLine(q)).toBe(`おねがい: ${MON.name}を3体 たおす。ごほうび: あおぞらパワー3。`);
  expect(guildQuestDetailLines(q)).toContain(questTermsLine(q));
});

// D-QUEST-WORDING-001 (#1116): とどける物と ごほうびを 取り違えない文にする。
it('あつめる/たおす/話す の おねがい と ごほうび を分けて書く', () => {
  setNpcs([
    { id: 'n1', name: 'そんちょう', x: 1, y: 1, lines: ['やあ'] },
    { id: 'n2', name: 'むらびと', x: 2, y: 1, lines: ['やあ'] },
  ]);
  const collect: GameQuestDef = { ...Q2, objective: { kind: 'collect', itemId: 'stone-water', count: 2 }, reward: { itemId: 'herb', count: 2, power: 6 } };
  const talk: GameQuestDef = { ...Q1, id: 'q3', objective: { kind: 'talk', npcId: 'n2', line: 'やあ' } };
  expect(questTermsLine(collect)).toBe('おねがい: 水の魔石を2こ あつめて とどける。ごほうび: やくそう ×2 と あおぞらパワー6。');
  expect(questTermsLine({ ...Q1, reward: { itemId: 'herb', count: 1 } })).toBe(`おねがい: ${MON.name}を3体 たおす。ごほうび: やくそう ×1。`);
  expect(questTermsLine(talk)).toBe('おねがい: むらびとと話す。ごほうび: なし。');
  expect(guildQuestDetailLines(collect).slice(-1)).toEqual(['とどけた 水の魔石 2こは ひきとるよ（いま持っている分も つかえる）。一人一度の依頼です。']);
  expect(guildQuestDetailLines(talk).slice(-1)).toEqual(['一人一度の依頼です。']);
  for (const q of [collect, Q1, talk]) {
    const all = [questTermsLine(q), ...guildQuestDetailLines({ ...q, intro: [] })].join('\n');
    expect(all).not.toMatch(/渡します|条件:|報酬:/);
  }
});

it('ギルド詳細は おねがい・ごほうび・ひきとり・一人一度を 1 回ずつだけ言う (I-07)', () => {
  const q = { ...Q2, reward: { itemId: 'herb', count: 2, power: 5 } };
  const lines = guildQuestDetailLines(q);
  const count = (re: RegExp) => lines.filter(l => re.test(l)).length;
  expect(count(/ごほうび/)).toBe(1);
  expect(count(/ひきとる/)).toBe(1);
  expect(count(/一人一度/)).toBe(1);
  // おねがい・ごほうび の行の後は 1 行にまとめる (390px の会話窓で送る回数を減らす)
  expect(lines.slice(lines.indexOf(questTermsLine(q)) + 1)).toEqual(['とどけた やくそう 2こは ひきとるよ（いま持っている分も つかえる）。一人一度の依頼です。']);
  // 討伐の依頼は ひきとりの説明が無く、一人一度だけ
  expect(guildQuestDetailLines(Q1).slice(-1)).toEqual(['一人一度の依頼です。']);
});
