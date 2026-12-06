/**
 * 戦いの記録 (battleGuard) を消すときの競合 (D-GUARD-DELETE-001, #1125)。
 * PDS は、もう無い記録を swapRecord 付きで消すと 200 {} (commit なし) を返す。
 * - 決着のターンを同時に 2 回送っても、報酬は 1 回だけ (後のほうは 409)
 * - そらのはね・リセットは消すのが目的なので、読んだ後に消えていても通す
 */
import { describe, it, expect, afterEach } from 'vitest';
import { p256 } from '@noble/curves/p256';
import { base64urlnopad } from '@scure/base';
import { sealEncounter, handleTeleport, handleTurn, handleReset, type ResolverEnv } from '../src/battle-resolver';
import { writeServerTokens } from '../src/oauth-store';
import { worldOverlay } from '@aozoraquest/core';
import { XP_EPOCH, type GameState } from '../src/game-state';

const USER = 'did:plc:alice';
const SERVER_DID = 'did:plc:testserver';
const SERVER_PDS = 'https://server-pds.example';
const USER_PDS = 'https://user-pds.example';
const NOW = 1_700_000_000;

function jwkJson(fill: number): string {
  const d = new Uint8Array(32).fill(fill);
  const pub = p256.getPublicKey(d, false);
  return JSON.stringify({ kty: 'EC', crv: 'P-256', x: base64urlnopad.encode(pub.slice(1, 33)), y: base64urlnopad.encode(pub.slice(33, 65)), d: base64urlnopad.encode(d), kid: `k${fill}` });
}
function mockKv() {
  const m = new Map<string, string>();
  return { get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => { m.set(k, v); }, delete: async (k: string) => { m.delete(k); } } as unknown as KVNamespace;
}
async function makeEnv(): Promise<ResolverEnv> {
  const kv = mockKv();
  await writeServerTokens(kv, { did: SERVER_DID, accessToken: 'AT', refreshToken: 'RT', tokenType: 'DPoP', expiresAt: NOW + 3600, pdsUrl: SERVER_PDS, authServer: 'https://bsky.social', updatedAt: NOW });
  return { OAUTH_CLIENT_PRIVATE_JWK: jwkJson(3), OAUTH_DPOP_PRIVATE_JWK: jwkJson(5), SERVER_DID, WORKER_DID: 'did:web:edge.aozoraquest.app', OAUTH_TOKENS: kv };
}

const DIAG = { archetype: 'warrior', rpgStats: { atk: 30, def: 25, agi: 15, int: 15, luk: 15 } };
// xpEpoch 済みの state (= ベータの区切りを通過済み)。省くと normalizeState が
// 「区切り前」と見なして jobXp と位置をリセットしてしまう (#534)。
const GS = (over: Partial<GameState> = {}): GameState => ({ did: USER, activeQuests: [], power: 5, playerXp: 100, jobXp: { warrior: 50 }, materials: {}, gear: [], x: 0, y: 0, xpEpoch: XP_EPOCH, version: 1, updatedAt: '', ...over });

/** 診断 + サーバー PDS (gameState + guard) の CAS を実装する統合モック。 */
function resolverMock(opts: { diagnosis?: unknown; gameState?: GameState } = {}) {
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

describe('戦いの記録を消すときの競合 (#1125)', () => {
  const orig = globalThis.fetch;
  afterEach(() => { globalThis.fetch = orig; });

  // #1125: 決着のターンを同時に 2 回送る (2 本の指・2 つのタブ)。2 つとも記録を読んでから消しに行くと、
  // 後の削除は「もう無い記録」を消すことになり、本物の PDS は 200 {} を返す。報酬は 1 回だけ。
  it('決着のターンを同時に 2 回送っても、報酬が入るのは 1 回だけ (後のほうは 409)', async () => {
    for (let seed = 1; seed < 400; seed++) {
      const env = await makeEnv();
      const m = resolverMock({ diagnosis: DIAG, gameState: GS({ power: 5 }) });
      globalThis.fetch = m.fn;
      const enc = await sealEncounter(env, USER, GS({ power: 5 }), 5, 5, seed, NOW);
      // 決着の直前まで進める (1 ターン先を試すため、ガードの中身を保存して戻す)。
      let turn = 0;
      for (; turn < 40; turn++) {
        const saved = new Map(m.store);
        const r = await handleTurn(env, USER, enc.battleId, turn, 'attack', NOW);
        if (r.outcome !== 'ongoing') { m.store.clear(); for (const [k, v] of saved) m.store.set(k, v); break; }
      }
      if (turn >= 40) continue;
      // 2 つのリクエストが両方とも記録を読み終えてから書きに行くよう、読みの返事をそろえる。
      let reads = 0;
      let release!: () => void;
      const bothRead = new Promise<void>((r) => { release = r; });
      globalThis.fetch = (async (url: string, init?: RequestInit) => {
        const res = await m.fn(url, init);
        if (url.includes('getRecord') && new URL(url).searchParams.get('collection') === 'app.aozoraquest.battleGuard') {
          if (++reads === 2) release();
          await bothRead;
        }
        return res;
      }) as unknown as typeof fetch;
      const before = (m.store.get('gs')!.value as GameState);
      const results = await Promise.allSettled([
        handleTurn(env, USER, enc.battleId, turn, 'attack', NOW),
        handleTurn(env, USER, enc.battleId, turn, 'attack', NOW),
      ]);
      const ok = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
      expect(ok).toHaveLength(1);
      expect(rejected[0]!.reason).toMatchObject({ status: 409 });
      const after = (m.store.get('gs')!.value as GameState);
      if ((ok[0] as PromiseFulfilledResult<{ outcome: string }>).value.outcome === 'win') expect(after.power).toBe(before.power - 1); // 1 戦ぶんだけ
      return;
    }
    throw new Error('決着する戦闘を作れなかった');
  });

  // #1125 レビュー: そらのはね・リセットは記録を消すこと自体が目的。読んだ後に消えていても 500 にしない。
  it('そらのはね・リセット: 読んだ後にガードが消えていても通る (消すのが目的なので)', async () => {
    const env = await makeEnv();
    const m = resolverMock({ diagnosis: DIAG, gameState: GS({ materials: { 'sky-feather': 2 } }) });
    const vanishing = (async (url: string, init?: RequestInit) => {
      const res = await m.fn(url, init);
      // ガードを読んだ直後に、別のリクエストが消した。
      if (url.includes('getRecord') && new URL(url).searchParams.get('collection') === 'app.aozoraquest.battleGuard') m.store.delete('guard');
      return res;
    }) as unknown as typeof fetch;
    globalThis.fetch = m.fn;
    await sealEncounter(env, USER, GS(), 5, 5, 12345, NOW);
    expect(m.store.has('guard')).toBe(true);
    globalThis.fetch = vanishing;
    const town = worldOverlay().spawn;
    await expect(handleTeleport(env, USER, town.x, town.y, NOW)).resolves.toMatchObject({ x: town.x, y: town.y });
    globalThis.fetch = m.fn;
    await sealEncounter(env, USER, GS(), 5, 5, 12345, NOW);
    globalThis.fetch = vanishing;
    await expect(handleReset(env, USER, NOW)).resolves.toEqual({ ok: true });
    expect(m.store.has('gs')).toBe(false);
  });

});
