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
const { analysis, claimGate } = vi.hoisted(() => ({ analysis: { read: vi.fn(async (): Promise<unknown> => null) }, claimGate: { wait: null as Promise<void> | null } }));
vi.mock('../atproto', () => ({
  createPost: vi.fn(async () => { order.push('createPost'); return { uri: 'at://did:plc:me/app.bsky.feed.post/t1', cid: 'c' }; }),
  createPostWithImages: vi.fn(async () => { order.push('createPostWithImages'); return { uri: 'at://did:plc:me/app.bsky.feed.post/i1', cid: 'c' }; }),
  getRecord: vi.fn(() => analysis.read()),
}));
vi.mock('../points', () => ({ bumpPower: vi.fn(async () => {}) }));
vi.mock('../post-processor', () => ({ processSelfPost: vi.fn(async () => { order.push('analysis'); return {}; }) }));
vi.mock('../world-server', () => ({
  serverClaimXp: vi.fn(async (_a: unknown, c: { postUri: string }) => {
    order.push(`claim:${c.postUri}`);
    if (claimGate.wait) await claimGate.wait;
    return { archetype: 'sage', granted: 3, jobXp: 3, duplicate: false, power: 8, streakDays: 1 };
  }),
}));
vi.mock('@/components/level-up-overlay', () => ({ notifyLevelUp: vi.fn() }));

import { sendSelfPost } from '../self-post';
import { processSelfPost } from '../post-processor';
import { serverClaimXp } from '../world-server';
import { clearPendingClaims, pendingClaims } from '../pending-claims';

const agent = {} as Agent;
const T1 = 'at://did:plc:me/app.bsky.feed.post/t1';

describe('sendSelfPost (D-WORLD-POST-001)', () => {
  beforeEach(() => { order.length = 0; clearPendingClaims(); claimGate.wait = null; analysis.read.mockImplementation(async () => null); });
  afterEach(() => vi.clearAllMocks());

  it('投稿の URI ですぐ申告し、返ったパワーを返す (積む職はサーバーが決める)', async () => {
    const r = await sendSelfPost(agent, 'did:plc:me', { text: 'こんにちは' });
    expect(r.uri).toBe(T1);
    expect((await r.claimed)?.power).toBe(8);
    expect(order[0]).toBe('createPost');
    expect(order).toContain(`claim:${T1}`);
    expect(serverClaimXp).toHaveBeenCalledTimes(1);
  });

  it('解析は申告を待たずに始まる (申告の往復中にタブを閉じても記録が始まっている。レビュー ★★3)', async () => {
    let release!: () => void;
    claimGate.wait = new Promise<void>((res) => { release = res; });
    const r = await sendSelfPost(agent, 'did:plc:me', { text: 'こんにちは' });
    await vi.waitFor(() => expect(processSelfPost).toHaveBeenCalledTimes(1));
    expect(order).toContain('analysis');
    release();
    expect((await r.claimed)?.power).toBe(8);
  });

  it('画像だけの投稿も申告される (解析は走らない)', async () => {
    const r = await sendSelfPost(agent, 'did:plc:me', { text: '', images: [{ blob: new Blob(['x'], { type: 'image/webp' }), alt: 'あおぞらワールドの 草原 にて' }] });
    expect((await r.claimed)?.power).toBe(8);
    expect(order).toEqual(['createPostWithImages', 'claim:at://did:plc:me/app.bsky.feed.post/i1']);
    expect(processSelfPost).not.toHaveBeenCalled();
  });

  it('診断が読めなくても申告は出る (client は診断を読まずに申告する。レビュー ★★2)', async () => {
    analysis.read.mockImplementation(async () => { throw new Error('PDS 502'); });
    const r = await sendSelfPost(agent, 'did:plc:me', { text: '' , images: [{ blob: new Blob(['x']), alt: '' }] });
    expect((await r.claimed)?.power).toBe(8);
    expect(pendingClaims()).toEqual([]);
  });

  it('申告が落ちたら今回の URI を保留し、次の投稿で出し直す', async () => {
    vi.mocked(serverClaimXp).mockRejectedValueOnce(new Error('edge down'));
    const r = await sendSelfPost(agent, 'did:plc:me', { text: 'a' });
    expect(await r.claimed).toBeNull();
    expect(pendingClaims().map((c) => c.postUri)).toEqual([T1]);
    order.length = 0;
    await (await sendSelfPost(agent, 'did:plc:me', { text: 'b' })).claimed;
    expect(order.filter((o) => o.startsWith('claim:'))).toEqual([`claim:${T1}`, `claim:${T1}`]); // 保留の出し直し + 今回 (モックが同じ URI。サーバー側は冪等)
    expect(pendingClaims()).toEqual([]);
  });
});
