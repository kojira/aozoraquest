import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Agent } from '@atproto/api';

// node 環境なので localStorage を用意する (pending-claims が使う)。
const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => { mem.set(k, v); },
  removeItem: (k: string) => { mem.delete(k); },
} as Storage;

const order: string[] = [];
const { analysis } = vi.hoisted(() => ({ analysis: { value: null as unknown } }));
vi.mock('../atproto', () => ({
  createPost: vi.fn(async () => { order.push('createPost'); return { uri: 'at://did:plc:me/app.bsky.feed.post/t1', cid: 'c' }; }),
  createPostWithImages: vi.fn(async () => { order.push('createPostWithImages'); return { uri: 'at://did:plc:me/app.bsky.feed.post/i1', cid: 'c' }; }),
  getRecord: vi.fn(async () => analysis.value),
}));
vi.mock('../points', () => ({ bumpPower: vi.fn(async () => {}) }));
vi.mock('../post-processor', () => ({ processSelfPost: vi.fn(async () => { order.push('analysis'); return {}; }) }));
vi.mock('../world-server', () => ({
  serverClaimXp: vi.fn(async (_a: unknown, c: { archetype: string; postUri: string }) => {
    order.push(`claim:${c.archetype}:${c.postUri}`);
    return { granted: 3, jobXp: 3, duplicate: false, power: 8, streakDays: 1 };
  }),
}));
vi.mock('@/components/level-up-overlay', () => ({ notifyLevelUp: vi.fn() }));

import { sendSelfPost } from '../self-post';
import { processSelfPost } from '../post-processor';
import { serverClaimXp } from '../world-server';
import { clearPendingClaims } from '../pending-claims';

const agent = {} as Agent;
const WARRIOR = { archetype: 'sage', rpgStats: { atk: 20, def: 20, agi: 20, int: 20, luk: 20 }, cognitiveScores: {} };

describe('sendSelfPost (D-WORLD-POST-001)', () => {
  beforeEach(() => { order.length = 0; clearPendingClaims(); analysis.value = WARRIOR; });
  afterEach(() => vi.clearAllMocks());

  it('申告は投稿の URI ですぐ走り、解析より先 (パワーが遅れない)', async () => {
    const r = await sendSelfPost(agent, 'did:plc:me', { text: 'こんにちは' });
    expect(r.uri).toBe('at://did:plc:me/app.bsky.feed.post/t1');
    expect((await r.claimed)?.power).toBe(8);
    await vi.waitFor(() => expect(processSelfPost).toHaveBeenCalledTimes(1));
    expect(order).toEqual(['createPost', 'claim:sage:at://did:plc:me/app.bsky.feed.post/t1', 'analysis']);
    expect(serverClaimXp).toHaveBeenCalledTimes(1);
  });

  it('画像だけの投稿も申告される (解析は走らない)', async () => {
    const r = await sendSelfPost(agent, 'did:plc:me', { text: '', images: [{ blob: new Blob(['x'], { type: 'image/webp' }), alt: 'あおぞらワールドの 草原 にて' }] });
    expect((await r.claimed)?.power).toBe(8);
    expect(order).toEqual(['createPostWithImages', 'claim:sage:at://did:plc:me/app.bsky.feed.post/i1']);
    expect(processSelfPost).not.toHaveBeenCalled();
  });

  it('見習い (診断なし) の投稿は novice で申告される', async () => {
    analysis.value = null;
    const r = await sendSelfPost(agent, 'did:plc:me', { text: 'はじめまして' });
    await r.claimed;
    expect(order[1]).toBe('claim:novice:at://did:plc:me/app.bsky.feed.post/t1');
  });

  it('申告が落ちても投稿は成功として返り、次の投稿で出し直す', async () => {
    vi.mocked(serverClaimXp).mockRejectedValueOnce(new Error('edge down'));
    const r = await sendSelfPost(agent, 'did:plc:me', { text: 'a' });
    expect(await r.claimed).toBeNull();
    order.length = 0;
    await (await sendSelfPost(agent, 'did:plc:me', { text: 'b' })).claimed;
    expect(order.filter((o) => o.startsWith('claim:'))).toEqual([
      'claim:sage:at://did:plc:me/app.bsky.feed.post/t1', // 保留の出し直し
      'claim:sage:at://did:plc:me/app.bsky.feed.post/t1', // 今回 (モックが同じ URI を返す。サーバー側は冪等)
    ]);
  });
});
