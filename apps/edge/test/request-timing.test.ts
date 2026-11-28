import { describe, it, expect, afterEach } from 'vitest';
import { timed, withRequestTiming } from '../src/request-timing';
import { getRecord } from '../src/pds';

const json = (s: number, b: unknown) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });

describe('request-timing (D-MOVE-PERF-001)', () => {
  const orig = globalThis.fetch;
  afterEach(() => { globalThis.fetch = orig; });

  it('リクエスト中に測った区間を Server-Timing に載せる (回数つき)', async () => {
    const res = await withRequestTiming(async () => {
      await timed('auth', async () => 1);
      await timed('pds-read.gameState', async () => 2);
      await timed('pds-read.gameState', async () => 3);
      return json(200, { ok: true });
    });
    const st = res.headers.get('server-timing') ?? '';
    expect(st).toMatch(/(^|, )auth;dur=\d+(\.\d+)?;desc="1"/);
    expect(st).toMatch(/pds-read\.gameState;dur=\d+(\.\d+)?;desc="2"/);
    expect(st).toMatch(/total;dur=\d+/);
    expect(res.headers.get('access-control-expose-headers')).toContain('server-timing');
    expect(await res.json()).toEqual({ ok: true });
  });

  it('並行するリクエストの区間は混ざらない', async () => {
    const run = (name: string) => withRequestTiming(async () => {
      await timed(name, () => new Promise((r) => setTimeout(r, 5)));
      return json(200, {});
    });
    const [a, b] = await Promise.all([run('only-a'), run('only-b')]);
    expect(a.headers.get('server-timing')).toContain('only-a');
    expect(a.headers.get('server-timing')).not.toContain('only-b');
    expect(b.headers.get('server-timing')).toContain('only-b');
    expect(b.headers.get('server-timing')).not.toContain('only-a');
  });

  it('リクエストの外では測らず、そのまま値を返す', async () => {
    expect(await timed('x', async () => 42)).toBe(42);
  });

  it('getRecord は collection の末尾の名前で pds-read を数える', async () => {
    globalThis.fetch = (async () => json(200, { uri: 'x', cid: 'c', value: {} })) as unknown as typeof fetch;
    const res = await withRequestTiming(async () => {
      await getRecord('https://pds.example', 'did:plc:x', 'app.aozoraquest.dev.battleGuard', 'k');
      return json(200, {});
    });
    expect(res.headers.get('server-timing')).toMatch(/pds-read\.battleGuard;dur=/);
  });
});
