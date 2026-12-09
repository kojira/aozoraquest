/**
 * 遭遇の記録を応答の後に書く (D-MOVE-PERF-001) と、書き込みの失敗が画面に届かない。サーバーのトークンが
 * 切れている・切れそうなときは、今までどおりその場で書く (D-MOVE-PERF-002, #1089)。失敗は遭遇の失敗になり、
 * 移動の返事は encounterFailed (「戦いを始められなかった」) のまま。
 */
import { describe, it, expect, afterEach } from 'vitest';
import { p256 } from '@noble/curves/p256';
import { base64urlnopad } from '@scure/base';
import { sealEncounter, type ResolverEnv } from '../src/battle-resolver';
import { withDeferredWork } from '../src/request-defer';
import { writeServerTokens } from '../src/oauth-store';
import { ServerWriteError } from '../src/server-pds';
import { XP_EPOCH, type GameState } from '../src/game-state';

const USER = 'did:plc:expiry';
const NOW = 1_700_000_000;

function jwkJson(fill: number): string {
  const d = new Uint8Array(32).fill(fill);
  const pub = p256.getPublicKey(d, false);
  return JSON.stringify({ kty: 'EC', crv: 'P-256', x: base64urlnopad.encode(pub.slice(1, 33)), y: base64urlnopad.encode(pub.slice(33, 65)), d: base64urlnopad.encode(d), kid: `k${fill}` });
}
async function makeEnv(expiresAt: number): Promise<ResolverEnv> {
  const m = new Map<string, string>();
  const kv = { get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => { m.set(k, v); }, delete: async (k: string) => { m.delete(k); } } as unknown as KVNamespace;
  await writeServerTokens(kv, { did: 'did:plc:server', accessToken: 'AT', refreshToken: 'RT', tokenType: 'DPoP', expiresAt, pdsUrl: 'https://server-pds.example', authServer: 'https://bsky.social', updatedAt: NOW });
  return { OAUTH_CLIENT_PRIVATE_JWK: jwkJson(3), OAUTH_DPOP_PRIVATE_JWK: jwkJson(5), SERVER_DID: 'did:plc:server', WORKER_DID: 'did:web:edge.example', OAUTH_TOKENS: kv };
}
const GS: GameState = { did: USER, activeQuests: [], power: 5, playerXp: 100, jobXp: { warrior: 50 }, materials: {}, gear: [], x: 0, y: 0, xpEpoch: XP_EPOCH, version: 1, updatedAt: '' };

/** 診断と、記録の読み書き。putRecord の終わった時刻を残す。 */
function pds() {
  const puts: number[] = [];
  const json = (s: number, b: unknown) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });
  const fn = (async (url: string) => {
    if (url.includes('plc.directory')) return json(200, { id: USER, service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://user-pds.example' }] });
    if (url.includes('getRecord')) {
      const col = new URL(url).searchParams.get('collection')!;
      return col.endsWith('.analysis') ? json(200, { uri: 'x', cid: 'd', value: { archetype: 'warrior', rpgStats: { atk: 30, def: 25, agi: 15, int: 15, luk: 15 } } }) : json(400, { error: 'RecordNotFound' });
    }
    await new Promise((r) => setTimeout(r, 20));
    puts.push(performance.now());
    return json(200, { uri: 'x', cid: 'c1' });
  }) as unknown as typeof fetch;
  return { fn, puts };
}

describe('サーバーのトークンが切れそうなら、遭遇の記録はその場で書く (D-MOVE-PERF-002)', () => {
  const orig = globalThis.fetch;
  afterEach(() => { globalThis.fetch = orig; });

  it('切れている: 遭遇は失敗になる (応答の後に回さない)', async () => {
    globalThis.fetch = pds().fn;
    const env = await makeEnv(NOW - 1);
    const later: Promise<unknown>[] = [];
    await expect(withDeferredWork((p) => later.push(p), () => sealEncounter(env, USER, GS, 5, 5, 12345, NOW))).rejects.toBeInstanceOf(ServerWriteError);
    await Promise.all(later);
  });

  it('もうすぐ切れる: 書き終えてから返る', async () => {
    const m = pds();
    globalThis.fetch = m.fn;
    const env = await makeEnv(NOW + 30);
    const later: Promise<unknown>[] = [];
    await withDeferredWork((p) => later.push(p), () => sealEncounter(env, USER, GS, 5, 5, 12345, NOW));
    expect(m.puts).toHaveLength(1);
    await Promise.all(later);
  });

  it('まだ十分ある: 今までどおり応答の後に書く', async () => {
    const m = pds();
    globalThis.fetch = m.fn;
    const env = await makeEnv(NOW + 3600);
    const later: Promise<unknown>[] = [];
    await withDeferredWork((p) => later.push(p), () => sealEncounter(env, USER, GS, 5, 5, 12345, NOW));
    expect(m.puts).toHaveLength(0);
    await Promise.all(later);
    expect(m.puts).toHaveLength(1);
  });
});
