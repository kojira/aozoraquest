/**
 * サーバーアカウント PDS への **OAuth (DPoP) 認証付き書き込み** — docs/21 §12.3 / M3。
 *
 * M2.5 で取得・保管した OAuth トークン (KV) を使い、サーバーアカウントの PDS に
 * putRecord / deleteRecord する。書き込みは DPoP バインド (sender-constrained) で、access token +
 * DPoP 鍵 (Worker Secret) + PDS 用 DPoP-Nonce (別 KV キー) を使う。
 *
 * **request Worker は refresh しない** (直列化維持 = §12.3)。token 失効/未 bootstrap は fail-closed で
 * ServerWriteError を投げ、上位は 503 に倒す (次の cron 補充を待つ)。読み取りは public getRecord
 * (pds.ts) で足りるので本モジュールは書き込み専用。
 */
import { dpopFetch } from './dpop-fetch';
import { readServerTokens, readPdsNonce, writePdsNonce } from './oauth-store';
import { readRateLimitHeaders, recordPdsUsage } from './pds-usage';
import { loadOAuthConfig, OAuthConfigError, type OAuthEnv } from './oauth-config';
import { PdsError } from './pds';
import { timed } from './request-timing';
import { defer } from './request-defer';

export interface ServerPdsEnv extends OAuthEnv {
  OAUTH_TOKENS?: KVNamespace;
}

/** 書き込み不能 (fail-closed) の理由。上位は 503 に振り分ける。 */
export class ServerWriteError extends Error {
  constructor(message: string, readonly reason: 'no-kv' | 'not-bootstrapped' | 'token-expired' | 'not-configured') {
    super(message);
  }
}

/** サーバー PDS への認証付き XRPC (POST)。DPoP + access token を付け、nonce を KV に反映。
 *  既定は JSON body (repo をサーバー DID に固定)。`raw` を渡すとそのバイト列をそのまま送る (uploadBlob)。 */
async function authedXrpc<T>(env: ServerPdsEnv, now: number, nsid: string, body: object, raw?: { bytes: Uint8Array; contentType: string }): Promise<T> {
  if (!env.OAUTH_TOKENS) throw new ServerWriteError('KV 未 binding', 'no-kv');
  const kv = env.OAUTH_TOKENS;
  const tokens = await readServerTokens(kv);
  if (!tokens) throw new ServerWriteError('サーバートークン未 bootstrap (管理画面で OAuth 連携が必要)', 'not-bootstrapped');
  if (now >= tokens.expiresAt) throw new ServerWriteError('access token 失効 (cron 補充待ち)', 'token-expired');
  let cfg;
  try {
    cfg = await timed('oauth-config', () => loadOAuthConfig(env));
  } catch (e) {
    if (e instanceof OAuthConfigError) throw new ServerWriteError(e.message, 'not-configured');
    throw e;
  }

  const nonce = (await timed('kv.pdsNonce', () => readPdsNonce(kv))) ?? undefined;
  let latest = nonce;
  // repo は常にサーバーアカウントの DID。**body の後に置き**、呼び出し側が誤って
  // repo を含めても上書きできないようにする (認証境界の固定。レビュー ★)。
  const res = await timed(`pds-write.${nsid.slice(nsid.lastIndexOf('.') + 1)}`, () => dpopFetch(
    `${tokens.pdsUrl}/xrpc/${nsid}`,
    raw
      ? { method: 'POST', headers: { 'content-type': raw.contentType }, body: raw.bytes.slice().buffer }
      : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, repo: tokens.did }) },
    { jwk: cfg.dpopJwk, accessToken: tokens.accessToken, now, nonce, onNonce: (n) => { latest = n; } },
  ));
  if (latest && latest !== nonce) await timed('kv.pdsNonce.write', () => writePdsNonce(kv, latest!)); // 次回のため保存 (別キー)

  // **レート上限のヘッダを拾って残す** (#548)。全ユーザーが 1 つのサーバーアカウント repo を
  // 共有しているので、ここが天井に近づいたら PDS を分割する必要がある。best-effort。
  // 5 分に 1 回 KV を読み書きする (dev のブラウザ経由で 650ms 待った)。数字を残すだけなので応答の後に回す (D-TURN-PERF-001)。
  const usage = timed('kv.pdsUsage', () => recordPdsUsage(kv, readRateLimitHeaders(res), now));
  if (!defer(usage)) await usage;

  const text = await res.text();
  let json: Record<string, unknown> = {};
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw new PdsError(`XRPC 非 JSON 応答 (${res.status})`, res.status);
    }
  }
  if (!res.ok) throw new PdsError(`XRPC ${res.status}: ${(json.message as string) ?? nsid}`, res.status, json.error as string | undefined);
  return json as T;
}

/**
 * サーバー repo に putRecord (認証付き)。`swapRecord` で CAS:
 *   期待 CID → その CID のときだけ上書き / null → 未存在のときだけ作成 / undefined → 無条件。
 * CAS 競合は PdsError.xrpcError === 'InvalidSwap'。
 */
export async function serverPutRecord(
  env: ServerPdsEnv,
  now: number,
  collection: string,
  rkey: string,
  record: object,
  swapRecord?: string | null,
): Promise<{ uri: string; cid: string }> {
  const body: Record<string, unknown> = { collection, rkey, record };
  if (swapRecord !== undefined) body.swapRecord = swapRecord;
  return authedXrpc<{ uri: string; cid: string }>(env, now, 'com.atproto.repo.putRecord', body);
}

/** サーバー repo に uploadBlob (認証付き)。返り値は PDS の blob ref ($type/ref/mimeType/size)。 */
export async function serverUploadBlob(env: ServerPdsEnv, now: number, bytes: Uint8Array, contentType: string): Promise<{ blob: unknown }> {
  return authedXrpc<{ blob: unknown }>(env, now, 'com.atproto.repo.uploadBlob', {}, { bytes, contentType });
}

/**
 * サーバー repo の deleteRecord (認証付き、swapRecord CAS 対応)。
 *
 * **swapRecord を付けたのに commit が返らなければ InvalidSwap にする** (#1125)。PDS は、もう無い記録を
 * 消すときは swapRecord を見ずに 200 `{}` を返す (questtest で確かめた)。それを「消せた」と受け取ると、
 * 同じ記録を 2 つのリクエストが同時に消しに来たとき 2 つとも通り、決着の報酬が 2 回出る。
 */
export async function serverDeleteRecord(env: ServerPdsEnv, now: number, collection: string, rkey: string, swapRecord?: string, opts: { goneOk?: boolean } = {}): Promise<void> {
  const body: Record<string, unknown> = { collection, rkey };
  if (swapRecord !== undefined) body.swapRecord = swapRecord;
  const res = await authedXrpc<{ commit?: unknown }>(env, now, 'com.atproto.repo.deleteRecord', body);
  if (swapRecord === undefined || res.commit) return;
  // 消すこと自体が目的の呼び出し (そらのはね・リセット) は、もう無ければそれでよい (goneOk)。
  if (opts.goneOk) return;
  console.warn(`CAS delete: 記録はもう無かった (${collection})。競合として扱う`);
  throw new PdsError('記録はもう無い (swapRecord の CID ではない)', 400, 'InvalidSwap');
}
