import { assertNpcImage, npcExpressionImage, NPC_EXPRESSION_NAME, NPC_IMAGE_BYTES, NPC_IMAGE_CID, npcImageCid, readNpcImageBytes, inspectNpcImage, type NpcDef, type NpcImageKind } from '@aozoraquest/core';
import { resolveDidDocument } from './service-auth';
import { pdsEndpointFromDoc } from './oauth-metadata';
import { adminNsidRoot, type WorldAuthoringEnv } from './world-authoring';
import { isAllowedLoopbackHttp } from './atproto-endpoints';

/** https on a public DNS name: no credentials, port, IP literal or internal name. A PDS endpoint is a bare origin; a blob redirect target also has a path and query. */
function isPublicHttpsUrl(url: URL, { allowPathAndQuery = false } = {}): boolean {
  const host = url.hostname.toLowerCase().replace(/\.+$/, '');
  return url.protocol === 'https:' && !url.username && !url.password && !url.port && !url.hash &&
    (allowPathAndQuery || (url.pathname === '/' && !url.search)) &&
    host.includes('.') && !/(^|\.)(localhost|local|internal|test|invalid)$/.test(host) && !/^[\d.]+$/.test(host) && !host.includes(':');
}

/** This route never accepts an upstream URL/DID. Only the configured primary author's saved NPCs are public. */
export async function handleNpcImage(req: Request, env: WorldAuthoringEnv): Promise<Response> {
  const fail = (status: number) => new Response('NPC image unavailable', { status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
  const url = new URL(req.url);
  const id = url.searchParams.get('npcId');
  const kind = url.searchParams.get('kind');
  const cid = url.searchParams.get('cid');
  // Optional expression portrait (D-DIALOGUE-005): same record/cid checks, only for kind=portrait.
  const expression = url.searchParams.get('expression');
  if (!id || id.length > 256 || (kind !== 'sprite' && kind !== 'portrait') || !cid || !NPC_IMAGE_CID.test(cid)) return fail(400);
  if (expression !== null && (kind !== 'portrait' || expression.length > 64 || !NPC_EXPRESSION_NAME.test(expression))) return fail(400);
  const did = (env.ADMIN_DIDS ?? '').split(',').map((s) => s.trim()).filter(Boolean)[0];
  if (!did) return fail(404);
  try {
    const doc = await resolveDidDocument(did);
    const pds = new URL(pdsEndpointFromDoc(doc as Parameters<typeof pdsEndpointFromDoc>[0], did));
    // A configured DID may migrate PDS, but must not turn this image route into a private-network proxy.
    // ローカル環境 (ALLOW_LOOPBACK_HTTP=1) の loopback PDS だけは例外 (#1018。既定では拒否のまま)。
    if (!isAllowedLoopbackHttp(pds) && !isPublicHttpsUrl(pds)) return fail(502);
    const fetchBounded = async (path: string, max: number, maxRedirects: 0 | 1) => {
      // One deadline covers the redirect hop too.
      const signal = AbortSignal.timeout(10000);
      let target = new URL(path, pds);
      let response: Response;
      for (let redirects = 0; ; redirects++) {
        // Workers fetch rejects redirect: 'error'; 'manual' returns the 3xx itself, so Location is checked before it is followed.
        response = await fetch(target.href, { redirect: 'manual', signal });
        if (response.status < 300 || response.status >= 400) break;
        await response.body?.cancel();
        const location = response.headers.get('location');
        if (redirects >= maxRedirects || !location) throw new Error(`PDS redirect refused (${response.status})`);
        target = new URL(location, target);
        if (!isPublicHttpsUrl(target, { allowPathAndQuery: true })) throw new Error('PDS redirect target refused');
      }
      if (!response.ok || !response.body) throw new Error(`PDS image read failed (${response.status})`);
      const length = response.headers.get('content-length');
      if (length && Number(length) > max) { await response.body.cancel(); throw new Error('PDS response too large'); }
      return { bytes: await readNpcImageBytes(response.body, max), type: response.headers.get('content-type')?.split(';')[0].trim() };
    };
    const query = new URLSearchParams({ repo: did, collection: `${adminNsidRoot(env)}.world.npcs`, rkey: 'self' });
    const record = JSON.parse(new TextDecoder().decode((await fetchBounded(`/xrpc/com.atproto.repo.getRecord?${query}`, 2 * 1024 * 1024, 0)).bytes)) as { value?: { npcs?: NpcDef[] } };
    if (!Array.isArray(record.value?.npcs)) return fail(404);
    const npc = record.value.npcs.find((n) => n.id === id);
    const image = expression !== null ? (npc ? npcExpressionImage(npc, expression) : undefined) : npc?.[kind === 'sprite' ? 'spriteImage' : 'portraitImage'];
    if (!image) return fail(404);
    assertNpcImage(image, kind as NpcImageKind);
    if (image.blob.ref.$link !== cid) return fail(404);
    const blobQuery = new URLSearchParams({ did, cid });
    // The PDS may hand the bytes over from its blob store (307 to a short-lived signed URL, D-NPCIMG-REDIRECT-001).
    const { bytes, type } = await fetchBounded(`/xrpc/com.atproto.sync.getBlob?${blobQuery}`, NPC_IMAGE_BYTES[kind], 1);
    if (type !== image.blob.mimeType || bytes.length !== image.blob.size || await npcImageCid(bytes) !== cid) return fail(422);
    const decoded = inspectNpcImage(bytes, kind);
    if (decoded.mimeType !== image.blob.mimeType || decoded.width !== image.width || decoded.height !== image.height) return fail(422);
    return new Response(bytes.slice().buffer, { headers: { 'content-type': decoded.mimeType, 'content-length': String(bytes.length), 'x-content-type-options': 'nosniff', 'cache-control': 'public, max-age=31536000, immutable', 'content-security-policy': "default-src 'none'; sandbox" } });
  } catch (err) {
    // A fetch error may quote the signed blob URL: never log URLs.
    console.warn('npc-image: upstream failed', err instanceof Error ? `${err.name}: ${err.message}`.replace(/https?:\S+/gi, '[url]').slice(0, 200) : 'unknown error');
    return fail(502);
  }
}
