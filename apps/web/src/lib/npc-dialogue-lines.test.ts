import { describe, expect, test } from 'vitest';
import type { NpcImage } from '@aozoraquest/core';
import { npcDialogueLines } from './npc-image';

// D-DIALOGUE-005: tags never reach displayed text; only a registered tag overrides the window portrait.
const sad: NpcImage = { width: 512, height: 768, blob: { $type: 'blob', ref: { $link: `bafkre${'a'.repeat(53)}` }, mimeType: 'image/webp', size: 10 } };
const npc = { id: 'futaba-bluesky', name: 'Blueskyちゃん', expressionImages: { sad } };

describe('npcDialogueLines', () => {
  test('strips the tag and selects the registered expression portrait for that line only', () => {
    const lines = npcDialogueLines(npc, ['[sad]おにいちゃんが……', 'ふつう', '[smile]にこ', '[worried]うーん']);
    expect(lines.map((l) => l.text)).toEqual(['おにいちゃんが……', 'ふつう', 'にこ', 'うーん']);
    expect(lines.every((l) => l.speaker === 'Blueskyちゃん')).toBe(true);
    expect(lines[0]!.portrait?.src).toContain('expression=sad');
    expect(lines[0]!.portrait?.src).toContain(`cid=${sad.blob.ref.$link}`);
    // Untagged / unregistered tags fall back to the window's normal portraitImage (no per-line portrait).
    expect(lines.slice(1).map((l) => l.portrait)).toEqual([undefined, undefined, undefined]);
    expect(npcDialogueLines({ id: 'x', name: 'X' }, ['[sad]やあ'])).toEqual([{ speaker: 'X', text: 'やあ' }]);
  });
});

describe('npcDialogueLines effect tags (E2)', () => {
  test('a tagged line carries the mapped StoryEffect and never shows the tag', () => {
    const lines = npcDialogueLines(npc, ['[sad][fx:silhouette-on]だれ？', 'ふつう', '[fx:fade-black]さようなら']);
    expect(lines.map((l) => l.text)).toEqual(['だれ？', 'ふつう', 'さようなら']);
    expect(lines.map((l) => l.effects)).toEqual([[{ kind: 'silhouette', show: true }], undefined, [{ kind: 'fade', to: 'black' }]]);
    expect(lines[0]!.portrait?.src).toContain('expression=sad');
  });
});

// D-HOMURA-SHOW-001: a line written entirely in （…） is narration, not the NPC's speech.
describe('npcDialogueLines narration', () => {
  const bluesky = { id: 'kodama-bluesky', name: 'Blueskyちゃん', spritePreset: 'bluesky' as const, expressionImages: { sad } };
  test('a （…） line has no speaker, portrait or voice; effects stay', () => {
    expect(npcDialogueLines(bluesky, ['（黒いすすの跡だけが、ゆらゆら残っている。）'])).toEqual([{ text: '（黒いすすの跡だけが、ゆらゆら残っている。）' }]);
    expect(npcDialogueLines(bluesky, ['[sad][fx:flash-red]（火がふきあがった。）'])).toEqual([{ text: '（火がふきあがった。）', effects: [{ kind: 'flash', color: 'red' }] }]);
  });
  test('a normal line and a line that only starts with （…） keep the speaker and voice', () => {
    const [normal, aside] = npcDialogueLines(bluesky, ['ようこそ。', '（小さな声で）……ようこそ。']);
    for (const l of [normal!, aside!]) { expect(l.speaker).toBe('Blueskyちゃん'); expect(l.voice).toBeDefined(); }
  });
});
