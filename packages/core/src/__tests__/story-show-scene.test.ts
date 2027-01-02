/**
 * D-HOMURA-SHOW-001: 物語の場面を見せるしくみ。
 * - 演出に「絵を見せる (show)・消す (hide)・ゆれ (shake)」。絵はデータにあるものだけ (monster:/npc:)
 * - シナリオのイベントが会話データの場面 `story.<名前>` を流す
 * - 全体が「（…）」の行は地の文 (話者を付けない)
 * - NPC の hideFlags: 立ち去ったあとは跡になる
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  isNarrationLine, isStoryEffectList, npcGone, setDialogue, setScenario, storySceneLines, validateDialogue, validateNpcs,
  type DialogueData, type NpcDef, type ScenarioEvent,
} from '../index.js';

const base: ScenarioEvent = { id: 'e1', title: '引き', when: [], setFlags: ['f1'], notice: 'そらが ひかった' };
const npc = (patch: Partial<NpcDef> = {}): NpcDef => ({ id: 'n', name: 'NPC', x: 0, y: 0, lines: ['hello'], ...patch });
const REQUIRED = ['opening.prologue', 'opening.rescue', 'opening.invitation', 'opening.handoff', 'opening.blessing',
  'guild.first', 'guild.return', 'inn.ask', 'inn.thanks', 'inn.decline', 'shop.tutorial'];
const withScenes = (extra: DialogueData['scenes']): DialogueData => ({ scenes: [...REQUIRED.map((id) => ({ id, lines: [{ text: `${id} の文` }] })), ...extra] });

afterEach(() => { setScenario(null); setDialogue(null); });

describe('演出: show / hide / shake', () => {
  it('データの絵を指す show と、hide・shake を受け付ける', () => {
    expect(isStoryEffectList([{ kind: 'show', art: 'monster:x-rocket', motion: 'descend' }, { kind: 'shake' }, { kind: 'hide' }])).toBe(true);
    expect(isStoryEffectList([{ kind: 'show', art: 'npc:homura-bird' }])).toBe(true);
    for (const m of ['descend', 'rise', 'appear', 'fly-away']) expect(isStoryEffectList([{ kind: 'show', art: 'npc:a', motion: m }])).toBe(true);
  });
  it('URL・知らない種類・知らない動き・余分なキーは弾く', () => {
    expect(isStoryEffectList([{ kind: 'show', art: 'https://example.com/a.png' }])).toBe(false);
    expect(isStoryEffectList([{ kind: 'show', art: 'tile:a' }])).toBe(false);
    expect(isStoryEffectList([{ kind: 'show', art: 'npc:a', motion: 'spin' }])).toBe(false);
    expect(isStoryEffectList([{ kind: 'shake', power: 9 }])).toBe(false);
    expect(isStoryEffectList([{ kind: 'hide', art: 'npc:a' }])).toBe(false);
  });
});

describe('シナリオの場面 (story.<名前>)', () => {
  it('会話データに story.* の場面を書け、storySceneLines で引ける', () => {
    const data = withScenes([{ id: 'story.x-arrive', lines: [{ text: 'ごう……', effects: [{ kind: 'shake' }] }, { npcId: 'homura-bird', text: 'くるぞ' }] }]);
    expect(() => validateDialogue(data)).not.toThrow();
    setDialogue(data);
    expect(storySceneLines('story.x-arrive')).toEqual([{ text: 'ごう……', effects: [{ kind: 'shake' }] }, { npcId: 'homura-bird', text: 'くるぞ' }]);
    expect(storySceneLines('story.none')).toEqual([]);
    expect(storySceneLines('inn.ask')).toEqual([]);
  });
  it('名前の形が違う場面は弾く', () => {
    expect(() => validateDialogue(withScenes([{ id: 'story.', lines: [{ text: 'x' }] }]))).toThrow(/知らない場面/);
    expect(() => validateDialogue(withScenes([{ id: 'story.X', lines: [{ text: 'x' }] }]))).toThrow(/知らない場面/);
  });
  it('イベントの scene は story.<名前> だけ', () => {
    expect(() => setScenario([{ ...base, scene: 'story.x-arrive' }])).not.toThrow();
    expect(() => setScenario([{ ...base, scene: 'inn.ask' }])).toThrow(/場面の名前/);
  });
});

describe('地の文の行', () => {
  it('全体が（…）なら地の文。先頭だけ（…）は発言のまま', () => {
    expect(isNarrationLine('（黒いすすの跡だけが、ゆらゆら残っている。）')).toBe(true);
    expect(isNarrationLine('[fx:flash-red]（ほのおが ふきあがった！）')).toBe(true);
    expect(isNarrationLine('（小さな声で）……ようこそ。')).toBe(false);
    expect(isNarrationLine('こんにちは')).toBe(false);
    expect(isNarrationLine('（あ）（い）')).toBe(false);
  });
});

describe('NPC の hideFlags', () => {
  it('どれかが立てば立ち去ったあと', () => {
    expect(npcGone(npc({ hideFlags: ['gone'] }), ['gone'])).toBe(true);
    expect(npcGone(npc({ hideFlags: ['gone'] }), [])).toBe(false);
    expect(npcGone(npc(), ['gone'])).toBe(false);
  });
  it('空・書式違いは弾く', () => {
    expect(() => validateNpcs([npc({ hideFlags: ['ok_flag'] })])).not.toThrow();
    expect(() => validateNpcs([npc({ hideFlags: [] })])).toThrow(/立ち去る/);
    expect(() => validateNpcs([npc({ hideFlags: ['Bad Flag'] })])).toThrow(/立ち去る/);
  });
  it("hideMark は 'none' だけ。hideFlags が無ければ弾く", () => {
    expect(() => validateNpcs([npc({ hideFlags: ['gone'], hideMark: 'none' })])).not.toThrow();
    for (const hideMark of ['soot', '', null, true]) {
      expect(() => validateNpcs([npc({ hideFlags: ['gone'], hideMark: hideMark as never })])).toThrow(/立ち去ったあとの見た目/);
    }
    expect(() => validateNpcs([npc({ hideMark: 'none' })])).toThrow(/立ち去るフラグが無い/);
  });
});
