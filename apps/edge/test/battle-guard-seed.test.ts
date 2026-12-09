/**
 * 戦いの記録 (battleGuard) に乱数の種を書かない (D-SEED-SECRET-001, #1088)。
 * 記録はサーバーのアカウントの PDS にあり、誰でも読める。種が書いてあると、遊ぶ人が全部のコマンドを
 * 手元で試して いちばん良いものを選べる (#348 の先読み)。種はサーバーの秘密から作り直す。
 */
import { describe, it, expect, afterEach } from 'vitest';
import { p256 } from '@noble/curves/p256';
import { base64urlnopad } from '@scure/base';
import { sealEncounter, handleTurn, type ResolverEnv } from '../src/battle-resolver';
import { readGuard } from '../src/battle-guard';
import { writeServerTokens } from '../src/oauth-store';
import { XP_EPOCH, type GameState } from '../src/game-state';

const USER = 'did:plc:seedsecret';
const NOW = 1_700_000_000;

function jwkJson(fill: number): string {
  const d = new Uint8Array(32).fill(fill);
  const pub = p256.getPublicKey(d, false);
  return JSON.stringify({ kty: 'EC', crv: 'P-256', x: base64urlnopad.encode(pub.slice(1, 33)), y: base64urlnopad.encode(pub.slice(33, 65)), d: base64urlnopad.encode(d), kid: `k${fill}` });
}
async function makeEnv(): Promise<ResolverEnv> {
  const m = new Map<string, string>();
  const kv = { get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => { m.set(k, v); }, delete: async (k: string) => { m.delete(k); } } as unknown as KVNamespace;
  await writeServerTokens(kv, { did: 'did:plc:server', accessToken: 'AT', refreshToken: 'RT', tokenType: 'DPoP', expiresAt: NOW + 3600, pdsUrl: 'https://server-pds.example', authServer: 'https://bsky.social', updatedAt: NOW });
  return { OAUTH_CLIENT_PRIVATE_JWK: jwkJson(3), OAUTH_DPOP_PRIVATE_JWK: jwkJson(5), SERVER_DID: 'did:plc:server', WORKER_DID: 'did:web:edge.example', OAUTH_TOKENS: kv };
}
const GS: GameState = { did: USER, activeQuests: [], power: 5, playerXp: 100, jobXp: { warrior: 50 }, materials: {}, gear: [], x: 0, y: 0, xpEpoch: XP_EPOCH, version: 1, updatedAt: '' };

/** サーバーの PDS (gameState + battleGuard の CAS)。putRecord に渡った記録をそのまま残す。 */
function serverPds() {
  const store = new Map<string, { value: unknown; cid: string }>([['gs', { value: GS, cid: 'gs0' }]]);
  const puts: unknown[] = [];
  let n = 0;
  const json = (s: number, b: unknown) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });
  const key = (col: string) => (col.endsWith('.gameState') ? 'gs' : col.endsWith('.battleGuard') ? 'guard' : col);
  const fn = (async (url: string, init: RequestInit = {}) => {
    if (url.includes('plc.directory')) return json(200, { id: USER, service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://user-pds.example' }] });
    if (url.includes('getRecord')) {
      const col = new URL(url).searchParams.get('collection')!;
      if (col.endsWith('.analysis')) return json(200, { uri: 'x', cid: 'd', value: { archetype: 'warrior', rpgStats: { atk: 30, def: 25, agi: 15, int: 15, luk: 15 } } });
      const rec = store.get(key(col));
      return rec ? json(200, { uri: 'x', cid: rec.cid, value: rec.value }) : json(400, { error: 'RecordNotFound' });
    }
    const b = JSON.parse(init.body as string) as { collection: string; record?: unknown; swapRecord?: string | null };
    const k = key(b.collection), cur = store.get(k);
    if (b.swapRecord === null && cur) return json(400, { error: 'InvalidSwap' });
    if (typeof b.swapRecord === 'string' && (!cur || cur.cid !== b.swapRecord)) return json(400, { error: 'InvalidSwap' });
    if (url.includes('deleteRecord')) { store.delete(k); return json(200, cur ? { commit: { cid: 'cm', rev: 'r' } } : {}); }
    if (k === 'guard') puts.push(b.record);
    store.set(k, { value: b.record, cid: `c${++n}` });
    return json(200, { uri: 'x', cid: `c${n}` });
  }) as unknown as typeof fetch;
  return { fn, store, puts };
}

/** 記録の中の、種を表す欄 (seed / pendingTurnSeed) の場所。 */
function seedPaths(v: unknown, path = ''): string[] {
  if (Array.isArray(v)) return v.flatMap((x, i) => seedPaths(x, `${path}[${i}]`));
  if (!v || typeof v !== 'object') return [];
  return Object.entries(v).flatMap(([k, x]) => [...(k === 'seed' || k === 'pendingTurnSeed' ? [`${path}.${k}`] : []), ...seedPaths(x, `${path}.${k}`)]);
}

describe('戦いの記録に乱数の種を書かない (D-SEED-SECRET-001)', () => {
  const orig = globalThis.fetch;
  afterEach(() => { globalThis.fetch = orig; });

  it('遭遇でもターンを進めても、putRecord に渡す記録に種が無い', async () => {
    const env = await makeEnv();
    const m = serverPds();
    globalThis.fetch = m.fn;
    const enc = await sealEncounter(env, USER, GS, 5, 5, 12345, NOW);
    await handleTurn(env, USER, enc.battleId, 0, 'guard', NOW);
    expect(m.puts.length).toBeGreaterThanOrEqual(2);
    for (const rec of m.puts) expect(seedPaths(rec)).toEqual([]);
  });

  it('同じ記録からは、サーバーはいつも同じターンの結果を出す', async () => {
    const env = await makeEnv();
    const m = serverPds();
    globalThis.fetch = m.fn;
    const enc = await sealEncounter(env, USER, GS, 5, 5, 12345, NOW);
    const sealed = m.store.get('guard')!;
    const first = await handleTurn(env, USER, enc.battleId, 0, 'attack', NOW);
    m.store.set('guard', sealed);
    const again = await handleTurn(env, USER, enc.battleId, 0, 'attack', NOW);
    expect(again.state).toEqual(first.state);
    expect(again.events).toEqual(first.events);
  });

  it('2 つの戦闘は種が違う。秘密が違えば同じ記録でも種が違う', async () => {
    const env = await makeEnv();
    const m = serverPds();
    globalThis.fetch = m.fn;
    const seeds: number[] = [];
    for (let i = 0; i < 2; i++) {
      await sealEncounter(env, USER, GS, 5, 5, 12345, NOW);
      const g = (await readGuard(env, USER))!.guard;
      expect(Number.isInteger(g.pendingTurnSeed)).toBe(true);
      seeds.push(g.pendingTurnSeed);
    }
    expect(seeds[0]).not.toBe(seeds[1]);
    const other = (await readGuard({ ...env, OAUTH_CLIENT_PRIVATE_JWK: jwkJson(7) }, USER))!.guard;
    expect(other.pendingTurnSeed).not.toBe(seeds[1]);
  });
});
