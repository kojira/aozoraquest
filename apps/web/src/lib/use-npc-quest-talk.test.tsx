// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { EQUIPMENT, MONSTERS, activeItems, setCharacters, setGameQuests, setItemOverrides, setNpcs, setStory, type EquipmentDef, type GameQuestDef, type NpcDef } from '@aozoraquest/core';
import { WorldServerError } from './world-server';
import { guildReception } from './npc-talk';
import { PARTY_LINES } from './party-lines';
import { useNpcQuestTalk } from './use-npc-quest-talk';
import { guildQuests, rankState } from './adventurer-rank-test-quests';

const accept = vi.hoisted(() => vi.fn());
const complete = vi.hoisted(() => vi.fn());
vi.mock('@/lib/world-server', async (orig) => ({ ...(await orig<typeof import('@/lib/world-server')>()), serverQuestAccept: accept, serverQuestComplete: complete }));

const MON = MONSTERS[0]!;
const quest = (id: string, title: string): GameQuestDef => ({ id, title, npcId: 'desk', intro: ['たのむ'], done: ['ありがとう'], objective: { kind: 'defeat', monsterId: MON.id, count: 1 } });
const DESK: NpcDef = { id: 'desk', name: 'うけつけ', x: 1, y: 1, lines: ['やあ'] };

const render = () => renderHook(() => useNpcQuestTalk({
  agent: null, moveBusyRef: { current: false }, tokenRef: { current: undefined }, flagsRef: { current: [] }, materialsRef: { current: {} },
  applyServerMaterials: () => {}, setServerPower: () => {}, setNotice: () => {}, waitForFreshDirectionRef: { current: false }, startEncounterRef: { current: () => {} },
}));
const viewGuildQuests = (r: ReturnType<typeof render>['result']) => {
  act(() => r.current.setNpcTalk(guildReception(DESK)));
  act(() => { void r.current.npcChoices!.find(c => c.label.startsWith('依頼を見る'))!.onSelect(); });
};

describe('useNpcQuestTalk ギルドの「依頼を見る」', () => {
  beforeEach(() => { setNpcs([DESK]); setGameQuests([quest('a', '達成した依頼'), quest('b', 'つぎの依頼'), quest('c', 'もうひとつ')]); });
  afterEach(() => { setGameQuests(null); setNpcs(null); });

  it('達成済みの依頼は一覧の件数に入らない', () => {
    const { result } = render();
    act(() => result.current.setQuest({ activeQuests: [], done: ['a'] }));
    viewGuildQuests(result);
    expect(result.current.npcTalk?.lines).toEqual(['どの依頼のこと？（1/1）']);
    expect(result.current.npcChoices?.map(c => c.label)).toEqual(['つぎの依頼（未受注）', 'もうひとつ（未受注）', '戻る']);
  });

  it('すべて達成済みなら「いま紹介できる依頼はないよ。」だけで、説明は流さない', () => {
    const { result } = render();
    act(() => result.current.setQuest({ activeQuests: [], done: ['a', 'b', 'c'] }));
    viewGuildQuests(result);
    expect(result.current.npcTalk?.lines).toEqual(['いま紹介できる依頼はないよ。']);
  });
});

describe('useNpcQuestTalk ギルドの「なかまを さがす」(D-PARTY-001 / D-RANK-001)', () => {
  const GUILD: NpcDef = { ...DESK, guildReception: true };
  const renderWith = () => renderHook(() => useNpcQuestTalk({
    agent: null, moveBusyRef: { current: false }, tokenRef: { current: undefined }, flagsRef: { current: [] }, materialsRef: { current: {} },
    applyServerMaterials: () => {}, setServerPower: () => {}, setNotice: () => {}, waitForFreshDirectionRef: { current: false }, startEncounterRef: { current: () => {} },
  }));
  beforeEach(() => { setNpcs([GUILD]); setGameQuests(guildQuests(GUILD.id)); setStory({ recruits: [{ id: 'r', name: 'カイト', archetype: 'warrior', guild: 'desk', line: 'よろしく。' }] }); });
  afterEach(() => { setStory(null); setGameQuests(null); setNpcs(null); });
  const labels = (r: ReturnType<typeof renderWith>['result']) => r.current.npcChoices?.map(c => c.label);
  const pick = (r: ReturnType<typeof renderWith>['result'], label: string) => act(() => { void r.current.npcChoices!.find(c => c.label === label)!.onSelect(); });

  it('ランク 1 でも出て、選ぶと ランク 2 まで あと いくつ かを話す (編成画面は開かない)', () => {
    const { result } = renderWith();
    act(() => result.current.setNpcTalk(guildReception(GUILD)));
    expect(labels(result)).toEqual([`依頼を見る(${guildQuests(GUILD.id).length})`, '報告する', 'なかまを さがす', '話す', 'やめる']);
    pick(result, 'なかまを さがす');
    expect(result.current.npcTalk?.guild).toBe('message');
    const r2 = rankState(2);
    expect(result.current.npcTalk?.lines).toEqual([`なかまを つれて いけるのは 冒険者ランク 2 から。ギルドの依頼を あと ${r2.questsDone.length} こ こなして、戦いに あと ${r2.battleWins} かい 勝ってね。`]);
  });

  it('ランク 2 から 選ぶと guild: party の段になる (編成画面を開く)。ガチャ (D-PARTY-002) では名前つきの冒険者がいなくても出る', () => {
    const { result } = renderWith();
    act(() => result.current.setQuest({ activeQuests: [], done: rankState(2).questsDone, battleWins: rankState(2).battleWins, adventurerRank: 2 }));
    setStory({ recruits: [] });
    act(() => result.current.setNpcTalk(guildReception(GUILD)));
    pick(result, 'なかまを さがす');
    expect(result.current.npcTalk?.guild).toBe('party');
  });
});

describe('useNpcQuestTalk ギルドの依頼の報告で冒険者ランクが上がる (D-RANK-001・D-RANK-002)', () => {
  const GUILD: NpcDef = { ...DESK, guildReception: true };
  beforeEach(() => { setNpcs([GUILD]); setGameQuests(guildQuests(GUILD.id)); complete.mockReset(); });
  afterEach(() => { setGameQuests(null); setNpcs(null); });
  const report = async (r: { current: ReturnType<typeof useNpcQuestTalk> }) => {
    act(() => r.current.setNpcTalk(guildReception(GUILD)));
    act(() => { void r.current.npcChoices!.find(c => c.label.startsWith('報告する'))!.onSelect(); });
    await act(async () => { await r.current.npcChoices![0]!.onSelect(); });
  };
  const hook = () => renderHook(() => useNpcQuestTalk({
    agent: {} as never, moveBusyRef: { current: false }, tokenRef: { current: undefined }, flagsRef: { current: [] }, materialsRef: { current: {} },
    applyServerMaterials: () => {}, setServerPower: () => {}, setNotice: () => {}, waitForFreshDirectionRef: { current: false }, startEncounterRef: { current: () => {} },
  }));
  const r2 = rankState(2), r3 = rankState(3);

  it('サーバーがランクを上げた報告で、受付が その場で「おめでとう！」と なかまの枠が ひらいたことを言う。上がらない報告では言わない', async () => {
    const before = r2.questsDone.slice(0, -1);
    const last = r2.questsDone.at(-1)!;
    const { result } = hook();
    act(() => result.current.setQuest({ activeQuests: [{ id: last, progress: 0 }], done: before, battleWins: r2.battleWins, adventurerRank: 1 }));
    complete.mockResolvedValueOnce({ activeQuests: [], questsDone: [...before, last], battleWins: r2.battleWins, adventurerRank: 2, power: 1, materials: {} });
    await report(result);
    expect(result.current.npcTalk?.lines).toEqual(['ありがとう', 'おめでとう！ 冒険者ランクが 2 に あがったよ。', 'なかまを もう ひとり つれて いけるよ。']);
    const next = r3.questsDone[r2.questsDone.length]!;
    act(() => result.current.setQuest({ activeQuests: [{ id: next, progress: 0 }], done: r2.questsDone, battleWins: r2.battleWins, adventurerRank: 2 }));
    complete.mockResolvedValueOnce({ activeQuests: [], questsDone: [...r2.questsDone, next], battleWins: r2.battleWins, adventurerRank: 2, power: 1, materials: {} });
    await report(result);
    expect(result.current.npcTalk?.lines).toEqual(['ありがとう']);
  });

  it('依頼は そろったが 勝ちが足りない報告では、受付が「あとは 戦いの けいけんだね（あと N 勝）」と言う', async () => {
    const before = r2.questsDone.slice(0, -1);
    const last = r2.questsDone.at(-1)!;
    const { result } = hook();
    act(() => result.current.setQuest({ activeQuests: [{ id: last, progress: 0 }], done: before, battleWins: 0, adventurerRank: 1 }));
    complete.mockResolvedValueOnce({ activeQuests: [], questsDone: [...before, last], battleWins: 0, adventurerRank: 1, power: 1, materials: {} });
    await report(result);
    expect(result.current.npcTalk?.lines).toEqual(['ありがとう', `依頼は じゅうぶん。あとは 戦いの けいけんだね（あと ${r2.battleWins} 勝）。`]);
  });
});

describe('useNpcQuestTalk 受付のメニューと「話す」', () => {
  const herb = 'herb';
  const FUTABA: NpcDef = { id: 'futaba', name: 'ふたば', x: 1, y: 1, guildReception: true, lines: ['やあ'],
    altLines: [{ flags: ['futaba_wings_done'], lines: ['小鳥が手紙を運んできたの。'] }] };
  const letter: GameQuestDef = { id: 'futaba-letter', title: 'ことりのおれい', npcId: 'futaba', personal: true, requireFlags: ['futaba_wings_done'],
    intro: ['小鳥が、おなかをすかせてるの。'], done: ['ありがとう'], objective: { kind: 'collect', itemId: herb, count: 1 } };
  const board: GameQuestDef = { ...quest('tool', '道具の手入れ'), npcId: 'futaba' };
  const flagsRef = { current: ['futaba_wings_done'] as string[] };
  const renderGuild = () => renderHook(() => useNpcQuestTalk({
    agent: null, moveBusyRef: { current: false }, tokenRef: { current: undefined }, flagsRef, materialsRef: { current: {} },
    applyServerMaterials: () => {}, setServerPower: () => {}, setNotice: () => {}, waitForFreshDirectionRef: { current: false }, startEncounterRef: { current: () => {} },
  }));
  const choose = (r: ReturnType<typeof renderGuild>['result'], label: string) => {
    let ret: unknown;
    act(() => { ret = r.current.npcChoices!.find(c => c.label === label)!.onSelect(); });
    return ret;
  };
  beforeEach(() => { setNpcs([FUTABA]); setGameQuests([board, letter]); flagsRef.current = ['futaba_wings_done']; });
  afterEach(() => { setGameQuests(null); setNpcs(null); });

  it('依頼を見る・報告する に件数を半角かっこで出す。0件なら件数なし。個人の頼みごとは 依頼を見る に数えない', () => {
    const { result } = renderGuild();
    act(() => result.current.setNpcTalk(guildReception(FUTABA)));
    expect(result.current.npcChoices?.map(c => c.label)).toEqual(['依頼を見る(1)', '報告する', 'なかまを さがす', '話す', 'やめる']);
    act(() => result.current.setQuest({ activeQuests: [{ id: 'futaba-letter', progress: 0 }], done: [] }));
    act(() => result.current.setNpcTalk(guildReception(FUTABA)));
    expect(result.current.npcChoices?.map(c => c.label)).toEqual(['依頼を見る(1)', '報告する(1)', 'なかまを さがす', '話す', 'やめる']);
  });

  it('依頼を見る は個人の頼みごとを出さない', () => {
    const { result } = renderGuild();
    act(() => result.current.setNpcTalk(guildReception(FUTABA)));
    choose(result, '依頼を見る(1)');
    expect(result.current.npcTalk?.guild).toBe('detail');
    expect(result.current.npcTalk?.acceptQuestId).toBe('tool');
  });

  it('話す は通信を待たずに、その場で受付の人のセリフに進む (メニューのあいさつを出し直さない)', () => {
    setGameQuests([board]);
    const { result } = renderGuild();
    act(() => result.current.setNpcTalk(guildReception(FUTABA)));
    const ret = choose(result, '話す');
    expect(ret).toBeUndefined();
    expect(result.current.npcTalk?.lines).toEqual(['小鳥が手紙を運んできたの。']);
    expect(result.current.npcTalk?.guild).toBe('message');
  });

  it('話す は倒れた仲間がいれば (読めている party から) 宿屋をすすめる', () => {
    setGameQuests([board]);
    const { result } = renderGuild();
    act(() => result.current.setParty({ ids: ['r'], hp: { r: 0 } }));
    act(() => result.current.setNpcTalk(guildReception(FUTABA)));
    choose(result, '話す');
    expect(result.current.npcTalk?.lines).toEqual([PARTY_LINES.hurt, '小鳥が手紙を運んできたの。']);
  });

  it('話す はセリフに続けて個人の頼みごとを頼み、はい/いいえ を出す', () => {
    const { result } = renderGuild();
    act(() => result.current.setNpcTalk(guildReception(FUTABA)));
    choose(result, '話す');
    expect(result.current.npcTalk?.lines).toEqual(['小鳥が手紙を運んできたの。', '小鳥が、おなかをすかせてるの。', 'うけますか？']);
    expect(result.current.npcTalk?.acceptQuestId).toBe('futaba-letter');
    expect(result.current.npcChoices?.map(c => c.label)).toEqual(['はい', 'いいえ']);
  });

  it('話す のセリフと頼みごとの出だしが同じ文なら、続けて 2 回は言わない (D-DEVPLAY-BUGS-004 M-S5)', () => {
    setGameQuests([board, { ...letter, intro: ['小鳥が手紙を運んできたの。', ...letter.intro] }]);
    const { result } = renderGuild();
    act(() => result.current.setNpcTalk(guildReception(FUTABA)));
    choose(result, '話す');
    expect(result.current.npcTalk?.lines).toEqual(['小鳥が手紙を運んできたの。', '小鳥が、おなかをすかせてるの。', 'うけますか？']);
  });

  it('報告する は受注中の個人の頼みごとも出す', () => {
    const { result } = renderGuild();
    act(() => result.current.setQuest({ activeQuests: [{ id: 'futaba-letter', progress: 0 }], done: [] }));
    act(() => result.current.setNpcTalk(guildReception(FUTABA)));
    choose(result, '報告する(1)');
    expect(result.current.npcChoices?.map(c => c.label)).toEqual(['ことりのおれい（やくそうを1こ (0/1)）', '戻る']);
  });
});

describe('useNpcQuestTalk 受注の知らせ (I-01)', () => {
  const GUILD: NpcDef = { ...DESK, guildReception: true };
  const named: GameQuestDef = { ...quest('feather', '{c:homura}の はね'), npcId: 'desk' };
  beforeEach(() => {
    setCharacters([{ id: 'homura', name: 'ほむら' }]);
    setNpcs([GUILD]); setGameQuests([named]);
    accept.mockReset(); accept.mockResolvedValue({ activeQuests: [{ id: 'feather', progress: 0 }], questsDone: [] });
  });
  afterEach(() => { setGameQuests(null); setNpcs(null); setCharacters(null); });

  it('地図の下の知らせとギルドの会話で、クエスト名の {c:id} を名前にする', async () => {
    const notices: (string | null)[] = [];
    const { result } = renderHook(() => useNpcQuestTalk({
      agent: {} as never, moveBusyRef: { current: false }, tokenRef: { current: undefined }, flagsRef: { current: [] }, materialsRef: { current: {} },
      applyServerMaterials: () => {}, setServerPower: () => {}, setNotice: (n) => { notices.push(n); }, waitForFreshDirectionRef: { current: false }, startEncounterRef: { current: () => {} },
    }));
    act(() => result.current.setNpcTalk(guildReception(GUILD)));
    act(() => { void result.current.npcChoices!.find(c => c.label.startsWith('依頼を見る'))!.onSelect(); });
    await act(async () => { await result.current.npcChoices!.find(c => c.label === '受注する')!.onSelect(); });
    expect(notices).toContain('「ほむらの はね」を請け負った!');
    expect(result.current.npcTalk?.lines[0]).toBe('『ほむらの はね』を請け負った！');
  });
});

describe('useNpcQuestTalk 報酬の装備を選ぶ (D-RARE-GEAR-001)', () => {
  const SWORD: EquipmentDef = { id: 'pc-t-sword', name: 'そらいろのつるぎ', slot: 'weapon', kind: 'sword', bonus: { atk: 7 }, grade: 1, price: { power: 0, materials: 0 }, precious: true };
  const STAFF: EquipmentDef = { id: 'pc-t-staff', name: 'そらいろのつえ', slot: 'weapon', kind: 'staff', bonus: { atk: 5, int: 4 }, grade: 1, price: { power: 0, materials: 0 }, precious: true };
  const PAINTER: NpcDef = { id: 'painter', name: 'えかき', x: 3, y: 3, lines: ['やあ'] };
  const side: GameQuestDef = { id: 'side-paint-blue', title: '空色のえのぐ', npcId: 'painter', intro: ['たのむ'], done: ['ありがとう！'], objective: { kind: 'collect', itemId: 'herb', count: 1 }, reward: { power: 5, choices: [SWORD.id, STAFF.id] } };
  beforeEach(() => {
    setItemOverrides({ items: activeItems(), equipment: [...EQUIPMENT, SWORD, STAFF] });
    setNpcs([PAINTER]); setGameQuests([side]);
    complete.mockReset();
  });
  afterEach(() => { setGameQuests(null); setNpcs(null); setItemOverrides(null); });
  const renderTalk = (archetype: string) => renderHook(() => useNpcQuestTalk({
    agent: {} as never, moveBusyRef: { current: false }, tokenRef: { current: undefined }, flagsRef: { current: [] }, materialsRef: { current: { herb: 1 } },
    applyServerMaterials: () => {}, setServerPower: () => {}, setNotice: () => {}, waitForFreshDirectionRef: { current: false }, startEncounterRef: { current: () => {} },
    archetypeRef: { current: archetype },
  }));

  it('お礼のあとに、主人公の職に合う品だけを「名前（部位 値）」で出し、「あとで」を張りつける。選ぶと choice を送ってもらう', async () => {
    complete.mockRejectedValueOnce(new WorldServerError('ほうびを えらんでほしい', 400, 'choice_required'));
    complete.mockResolvedValueOnce({ activeQuests: [], questsDone: [side.id], power: 10, materials: {}, rewarded: { power: 5, equipment: SWORD.id }, pieces: [{ rkey: 'quest-side-paint-blue', itemId: SWORD.id, level: 0 }] });
    const { result } = renderTalk('guardian');
    act(() => result.current.setQuest({ activeQuests: [{ id: side.id, progress: 0 }], done: [] }));
    await act(async () => { result.current.openDirectNpc(PAINTER); });
    expect(result.current.npcTalk?.lines).toEqual(['ありがとう！', 'おれいを ひとつ えらんでね。']);
    expect(result.current.npcChoices!.map((c) => c.label)).toEqual(['そらいろのつるぎ（ぶき こうげき +7）', 'あとで']);
    expect(result.current.npcChoices!.at(-1)!.pinned).toBe(true);
    await act(async () => { await result.current.npcChoices![0]!.onSelect(); });
    expect(complete).toHaveBeenLastCalledWith(expect.anything(), side.id, undefined, SWORD.id);
    expect(result.current.npcTalk?.lines.at(-1)).toBe('そらいろのつるぎとあおぞらパワー5をもらった！');
  });

  it('「あとで」を選ぶと会話を閉じ、クエストは進行中のまま', async () => {
    complete.mockRejectedValueOnce(new WorldServerError('ほうびを えらんでほしい', 400, 'choice_required'));
    const { result } = renderTalk('mage');
    act(() => result.current.setQuest({ activeQuests: [{ id: side.id, progress: 0 }], done: [] }));
    await act(async () => { result.current.openDirectNpc(PAINTER); });
    expect(result.current.npcChoices!.map((c) => c.label)).toEqual(['そらいろのつえ（ぶき こうげき +5 かしこさ +4）', 'あとで']);
    act(() => { void result.current.npcChoices!.at(-1)!.onSelect(); });
    expect(result.current.npcTalk).toBeNull();
  });

  it('合う品が 3 つ以上なら 2 品ずつのページにし、次へ・前へ を下端に張りつける', async () => {
    complete.mockRejectedValueOnce(new WorldServerError('ほうびを えらんでほしい', 400, 'choice_required'));
    setGameQuests([{ ...side, reward: { power: 5, choices: [SWORD.id, STAFF.id, 'wp-knife'] } }]);
    const { result } = renderTalk('fighter'); // 剣・杖・共用 すべて装備できる
    act(() => result.current.setQuest({ activeQuests: [{ id: side.id, progress: 0 }], done: [] }));
    await act(async () => { result.current.openDirectNpc(PAINTER); });
    expect(result.current.npcChoices!.map((c) => c.label)).toEqual([expect.stringContaining('そらいろのつるぎ'), expect.stringContaining('そらいろのつえ'), '次へ', 'あとで']);
    act(() => { void result.current.npcChoices!.find((c) => c.label === '次へ')!.onSelect(); });
    expect(result.current.npcChoices!.map((c) => c.label)).toEqual([expect.stringContaining('ナイフ'), '前へ', 'あとで']);
    expect(result.current.npcChoices!.filter((c) => c.pinned).map((c) => c.label)).toEqual(['前へ', 'あとで']);
    expect(result.current.quest.activeQuests).toEqual([{ id: side.id, progress: 0 }]);
  });
});


describe('useNpcQuestTalk 受付が話し相手 (talk) の依頼 (D-DEVPLAY-BUGS-003 M-R1)', () => {
  const GUILD: NpcDef = { ...DESK, guildReception: true };
  const TAMER: NpcDef = { id: 'tamer', name: 'むかしの竜使い', x: 5, y: 5, lines: ['うむ'] };
  const ask = (npcId: string, personal = false): GameQuestDef => ({ id: 'ask', title: '歌をきく', npcId, intro: ['たのむ'], done: ['たすかった'], progress: ['まだかな'], objective: { kind: 'talk', npcId: 'desk', line: '古い歌はね…' }, ...(personal ? { personal: true } : {}) });
  beforeEach(() => { setNpcs([GUILD, TAMER]); complete.mockReset(); });
  afterEach(() => { setGameQuests(null); setNpcs(null); });
  const hook = () => renderHook(() => useNpcQuestTalk({
    agent: {} as never, moveBusyRef: { current: false }, tokenRef: { current: 'tok' }, flagsRef: { current: [] }, materialsRef: { current: {} },
    applyServerMaterials: () => {}, setServerPower: () => {}, setNotice: () => {}, waitForFreshDirectionRef: { current: false }, startEncounterRef: { current: () => {} },
  }));
  const talk = async (r: { current: ReturnType<typeof useNpcQuestTalk> }) => {
    act(() => r.current.setNpcTalk(guildReception(GUILD)));
    await act(async () => { await r.current.npcChoices!.find(c => c.label === '話す')!.onSelect(); });
  };

  it.each([['ほかの人の依頼', ask('tamer')], ['受付自身の頼みごと', ask('desk', true)]])('%s: 「話す」で達成し、読み終えたら受付へ戻る', async (_name, q) => {
    setGameQuests([q]);
    complete.mockResolvedValueOnce({ activeQuests: [], questsDone: ['ask'], power: 1, materials: {} });
    const { result } = hook();
    act(() => result.current.setQuest({ activeQuests: [{ id: 'ask', progress: 0 }], done: [] }));
    await talk(result);
    expect(complete).toHaveBeenCalledWith(expect.anything(), 'ask', 'tok', undefined);
    expect(result.current.npcTalk).toMatchObject({ guild: 'message', lines: ['古い歌はね…', '『歌をきく』を達成した！'] });
  });

  it('受けていない・達成済みなら、いつもの話をするだけ', async () => {
    setGameQuests([ask('tamer')]);
    const { result } = hook();
    await talk(result);
    expect(result.current.npcTalk).toMatchObject({ guild: 'message', lines: ['やあ'] });
    act(() => result.current.setQuest({ activeQuests: [], done: ['ask'] }));
    await talk(result);
    expect(result.current.npcTalk).toMatchObject({ guild: 'message', lines: ['やあ'] });
    expect(complete).not.toHaveBeenCalled();
  });

  it('受けていても、受付のメニューは変わらない (ほかの人の依頼は「報告する」に出ない)', () => {
    setGameQuests([ask('tamer')]);
    const { result } = hook();
    act(() => result.current.setQuest({ activeQuests: [{ id: 'ask', progress: 0 }], done: [] }));
    act(() => result.current.setNpcTalk(guildReception(GUILD)));
    expect(result.current.npcChoices!.map(c => c.label)).toEqual(['依頼を見る', '報告する', 'なかまを さがす', '話す', 'やめる']);
  });
});
