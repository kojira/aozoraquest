import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Agent } from '@atproto/api';

/** exp 付きの偽 JWT (キャッシュ用に exp を読ませる)。 */
function fakeJwt(exp: number): string {
  return `h.${btoa(JSON.stringify({ exp }))}.s`;
}
/** getServiceAuth をカウントするモック agent。 */
function mockAgent(exp: number) {
  let calls = 0;
  const agent = { com: { atproto: { server: { getServiceAuth: async () => { calls++; return { data: { token: fakeJwt(exp) } }; } } } } } as unknown as Agent;
  return { agent, calls: () => calls };
}

describe('world-server (サーバー権威 API クライアント)', () => {
  const origFetch = globalThis.fetch;
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('VITE_EDGE_URL', 'https://edge.test');
    vi.stubEnv('VITE_EDGE_DID', 'did:web:edge.test');
  });
  afterEach(() => { globalThis.fetch = origFetch; vi.unstubAllEnvs(); });

  it('serverMove: Bearer + {dx,dy} を /api/world/move に POST し結果を返す', async () => {
    const { serverMove } = await import('../world-server');
    const { agent } = mockAgent(Date.now() / 1000 + 300);
    let seen: { url: string; headers: Headers; body: unknown } | undefined;
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      seen = { url, headers: new Headers(init.headers), body: JSON.parse(init.body as string) };
      return new Response(JSON.stringify({ x: 3, y: 4, terrain: 'plains' }), { status: 200 });
    }) as unknown as typeof fetch;
    const r = await serverMove(agent, 1, 0);
    expect(r).toMatchObject({ x: 3, y: 4, terrain: 'plains' });
    expect(seen!.url).toBe('https://edge.test/api/world/move');
    expect(seen!.headers.get('authorization')).toMatch(/^Bearer /);
    expect(seen!.body).toEqual({ dx: 1, dy: 0 });
  });

  it('serverTurn: /api/battle/turn に POST', async () => {
    const { serverTurn } = await import('../world-server');
    const { agent } = mockAgent(Date.now() / 1000 + 300);
    let body: unknown;
    globalThis.fetch = (async (_u: string, init: RequestInit) => { body = JSON.parse(init.body as string); return new Response(JSON.stringify({ state: {}, events: [], outcome: 'ongoing' }), { status: 200 }); }) as unknown as typeof fetch;
    const r = await serverTurn(agent, 'btl-1', 2, 'attack');
    expect(r.outcome).toBe('ongoing');
    expect(body).toEqual({ battleId: 'btl-1', turn: 2, command: 'attack' });
  });

  it('serverTurn は item のとき itemId を送り、serverShopBuy は /api/shop/buy に itemId と rkey を送る (D-ITEM-001)', async () => {
    const { serverTurn, serverShopBuy } = await import('../world-server');
    const { agent } = mockAgent(Date.now() / 1000 + 300);
    const seen: Array<{ url: string; body: unknown }> = [];
    globalThis.fetch = (async (url: string, init: RequestInit) => { seen.push({ url, body: JSON.parse(init.body as string) }); return new Response(JSON.stringify({ state: {}, events: [], outcome: 'ongoing', power: 7, materials: {} }), { status: 200 }); }) as unknown as typeof fetch;
    await serverTurn(agent, 'btl-1', 3, 'item', undefined, 'nemuri-kona');
    await serverShopBuy(agent, 'nemuri-kona', 'b-1', 'tok');
    expect(seen[0]).toEqual({ url: 'https://edge.test/api/battle/turn', body: { battleId: 'btl-1', turn: 3, command: 'item', itemId: 'nemuri-kona' } });
    expect(seen[1]).toEqual({ url: 'https://edge.test/api/shop/buy', body: { itemId: 'nemuri-kona', rkey: 'b-1', token: 'tok' } });
  });

  it('quest DTOs carry full arrays and route only the chosen ID with distinct auth scopes', async () => {
    const { serverQuestAccept, serverQuestComplete, serverState, serverTurn } = await import('../world-server');
    const scopes: string[] = [];
    const agent = { com: { atproto: { server: { getServiceAuth: async ({ lxm }: { lxm: string }) => {
      scopes.push(lxm); return { data: { token: fakeJwt(Date.now() / 1000 + 300) } };
    } } } } } as unknown as Agent;
    const activeQuests = [{ id: 'a', progress: 3 }, { id: 'b', progress: 0 }];
    const requests: Array<{ url: string; body: unknown }> = [];
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      requests.push({ url, body: init.body ? JSON.parse(init.body as string) : undefined });
      const snapshot = { activeQuests, questsDone: ['done'], power: 10, materials: {} };
      return Response.json(url.endsWith('/me/state') ? { state: snapshot, initialized: false } : snapshot);
    }) as typeof fetch;
    expect((await serverState(agent)).state.activeQuests).toEqual(activeQuests);
    expect((await serverQuestAccept(agent, 'b')).activeQuests).toEqual(activeQuests);
    expect((await serverQuestComplete(agent, 'b')).activeQuests).toEqual(activeQuests);
    expect(requests.slice(1).map(r => r.body)).toEqual([{ questId: 'b' }, { questId: 'b' }]);
    expect(scopes).toContain('app.aozoraquest.quest.accept');
    expect(scopes).toContain('app.aozoraquest.quest.complete');
    globalThis.fetch = (async () => Response.json({ state: {}, events: [], outcome: 'win', activeQuests: [], questsDone: ['a', 'b'] })) as typeof fetch;
    expect((await serverTurn(agent, 'battle', 0, 'attack')).activeQuests).toEqual([]);
  });

  it('エラー応答は WorldServerError (status 付き)', async () => {
    const { serverMove, WorldServerError } = await import('../world-server');
    const { agent } = mockAgent(Date.now() / 1000 + 300);
    globalThis.fetch = (async () => new Response(JSON.stringify({ error: 'server_write_unavailable', reason: 'auth' }), { status: 503 })) as unknown as typeof fetch;
    const err = await serverMove(agent, 1, 0).catch((e) => e);
    expect(err).toBeInstanceOf(WorldServerError);
    expect(err.status).toBe(503);
  });

  it('service auth トークンは lxm ごとにキャッシュ (2回呼んでも getServiceAuth 1回)', async () => {
    const { serverMove } = await import('../world-server');
    const { agent, calls } = mockAgent(Date.now() / 1000 + 300);
    globalThis.fetch = (async () => new Response(JSON.stringify({ x: 0, y: 0, terrain: 'plains' }), { status: 200 })) as unknown as typeof fetch;
    await serverMove(agent, 1, 0);
    await serverMove(agent, 0, 1);
    expect(calls()).toBe(1); // 同一 lxm はキャッシュ再利用
  });

  // 戦闘のターンで、送る前に getServiceAuth を待つことがあった (dev で 28 回中 7 回、140〜190ms。D-TURN-PERF-001)。
  // 切れそうなトークンは使いながら裏で取り直し、押したときは待たない。
  it('service auth トークンが切れそうなら、手元のトークンで送りつつ裏で取り直す (送る前に待たない)', async () => {
    const { serverMove } = await import('../world-server');
    let calls = 0;
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const now = Date.now() / 1000;
    const agent = { com: { atproto: { server: { getServiceAuth: async () => {
      calls++;
      if (calls > 1) await gate; // 2 回目 (取り直し) は返事が遅い
      return { data: { token: fakeJwt(calls === 1 ? now + 40 : now + 60) } };
    } } } } } as unknown as Agent;
    const sent: string[] = [];
    globalThis.fetch = (async (_u: string, init: RequestInit) => { sent.push(new Headers(init.headers).get('authorization')!); return new Response(JSON.stringify({ x: 0, y: 0, terrain: 'plains' }), { status: 200 }); }) as unknown as typeof fetch;
    await serverMove(agent, 1, 0); // 1 回目: 取る (残り 40 秒)
    await serverMove(agent, 0, 1); // 2 回目: 取り直しの返事を待たずに送れる
    expect(sent).toHaveLength(2);
    expect(sent[1]).toBe(sent[0]);
    expect(calls).toBe(2); // 裏で取り直している
    release();
    await new Promise((r) => setTimeout(r, 0));
    await serverMove(agent, 1, 0);
    expect(sent[2]).not.toBe(sent[0]); // 取り直したトークンを使う
    expect(calls).toBe(2);
  });

  it('タイムアウト/通信断は WorldServerError(status 0, code timeout/network) で throw (fail-closed)', async () => {
    const { serverMove, WorldServerError } = await import('../world-server');
    const { agent } = mockAgent(Date.now() / 1000 + 300);
    globalThis.fetch = (async () => { throw new DOMException('timed out', 'TimeoutError'); }) as unknown as typeof fetch;
    const err = await serverMove(agent, 1, 0).catch((e) => e);
    expect(err).toBeInstanceOf(WorldServerError);
    expect(err.status).toBe(0);
    expect(err.code).toBe('timeout');
  });

  it('401 応答は該当 lxm のトークンキャッシュを捨てて次回再取得する (401 ループ回避)', async () => {
    const { serverMove } = await import('../world-server');
    const { agent, calls } = mockAgent(Date.now() / 1000 + 300);
    globalThis.fetch = (async () => new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 })) as unknown as typeof fetch;
    await serverMove(agent, 1, 0).catch(() => {});
    await serverMove(agent, 0, 1).catch(() => {});
    expect(calls()).toBe(2); // 401 で evict → 2 回目も getServiceAuth し直す (キャッシュなら 1)
  });

  it('worldServerEnabled は env 有無で決まる', async () => {
    const mod = await import('../world-server');
    expect(mod.worldServerEnabled).toBe(true);
  });
});
