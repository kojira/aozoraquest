/**
 * 戦闘のテストで使う、診断 + サーバー PDS (gameState + battleGuard の CAS) のふり。
 * 本物の PDS と同じく、無い記録を消すと 200 {} (commit なし。#1125)。
 */
import { p256 } from '@noble/curves/p256';
import { base64urlnopad } from '@scure/base';
import type { ResolverEnv } from '../../src/battle-resolver';
import { writeServerTokens } from '../../src/oauth-store';
import { XP_EPOCH, type GameState } from '../../src/game-state';

export const USER = 'did:plc:alice';
const SERVER_DID = 'did:plc:testserver';
const SERVER_PDS = 'https://server-pds.example';
const USER_PDS = 'https://user-pds.example';
export const NOW = 1_700_000_000;

function jwkJson(fill: number): string {
  const d = new Uint8Array(32).fill(fill);
  const pub = p256.getPublicKey(d, false);
  return JSON.stringify({ kty: 'EC', crv: 'P-256', x: base64urlnopad.encode(pub.slice(1, 33)), y: base64urlnopad.encode(pub.slice(33, 65)), d: base64urlnopad.encode(d), kid: `k${fill}` });
}
function mockKv() {
  const m = new Map<string, string>();
  return { get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => { m.set(k, v); }, delete: async (k: string) => { m.delete(k); } } as unknown as KVNamespace;
}
/** serverTokenTtl = サーバーの書き込みの鍵が切れるまで (秒)。1 時間より先を試すときに延ばす。 */
export async function makeEnv(serverTokenTtl = 3600): Promise<ResolverEnv> {
  const kv = mockKv();
  await writeServerTokens(kv, { did: SERVER_DID, accessToken: 'AT', refreshToken: 'RT', tokenType: 'DPoP', expiresAt: NOW + serverTokenTtl, pdsUrl: SERVER_PDS, authServer: 'https://bsky.social', updatedAt: NOW });
  return { OAUTH_CLIENT_PRIVATE_JWK: jwkJson(3), OAUTH_DPOP_PRIVATE_JWK: jwkJson(5), SERVER_DID, WORKER_DID: 'did:web:edge.aozoraquest.app', OAUTH_TOKENS: kv };
}

export const DIAG = { archetype: 'warrior', rpgStats: { atk: 30, def: 25, agi: 15, int: 15, luk: 15 } };
// xpEpoch 済みの state (= ベータの区切りを通過済み)。省くと normalizeState が
// 「区切り前」と見なして jobXp と位置をリセットしてしまう (#534)。
export const GS = (over: Partial<GameState> = {}): GameState => ({ did: USER, activeQuests: [], power: 5, playerXp: 100, jobXp: { warrior: 50 }, materials: {}, gear: [], x: 0, y: 0, xpEpoch: XP_EPOCH, version: 1, updatedAt: '', ...over });

/** 診断 + サーバー PDS (gameState + guard) の CAS を実装する統合モック。 */
export function resolverMock(opts: { diagnosis?: unknown; gameState?: GameState } = {}) {
  const store = new Map<string, { value: unknown; cid: string }>();
  if (opts.gameState) store.set('gs', { value: opts.gameState, cid: 'gs0' });
  const guardKey = 'guard';
  let counter = 0;
  const json = (s: number, b: unknown) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });
  const which = (col: string) => (col === 'app.aozoraquest.gameState' ? 'gs' : col === 'app.aozoraquest.battleGuard' ? guardKey : col);
  const fn = (async (url: string, init: RequestInit = {}) => {
    if (url.includes('plc.directory')) return json(200, { id: USER, service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: USER_PDS }] });
    if (url.includes('getRecord')) {
      const u = new URL(url);
      const col = u.searchParams.get('collection')!;
      if (col === 'app.aozoraquest.analysis') return opts.diagnosis ? json(200, { uri: 'x', cid: 'd', value: opts.diagnosis }) : json(400, { error: 'RecordNotFound' });
      const rec = store.get(which(col));
      return rec ? json(200, { uri: 'x', cid: rec.cid, value: rec.value }) : json(400, { error: 'RecordNotFound' });
    }
    const b = JSON.parse(init.body as string) as { collection: string; record?: unknown; swapRecord?: string | null };
    const k = which(b.collection);
    const cur = store.get(k);
    if (url.includes('putRecord')) {
      if (b.swapRecord === null && cur) return json(400, { error: 'InvalidSwap' });
      if (typeof b.swapRecord === 'string' && (!cur || cur.cid !== b.swapRecord)) return json(400, { error: 'InvalidSwap' });
      const cid = `c${++counter}`;
      store.set(k, { value: b.record, cid });
      return json(200, { uri: 'x', cid });
    }
    if (url.includes('deleteRecord')) {
      // 本物の PDS と同じく、無い記録を消すと swapRecord を見ずに 200 で commit なし (#1125)。
      if (!cur) return json(200, {});
      if (typeof b.swapRecord === 'string' && cur.cid !== b.swapRecord) return json(400, { error: 'InvalidSwap' });
      store.delete(k);
      return json(200, { commit: { cid: 'cm', rev: 'r' } });
    }
    return json(404, { error: 'nf' });
  }) as unknown as typeof fetch;
  return { fn, store };
}

