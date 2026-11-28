/**
 * テスト用: 管理者の repo を「管理者の PDS」として fetch で返す (D-PDS-READ-001)。
 * web は管理者の repo を DID → PDS で引いて無認証で読むので、テストも同じ経路 (plc → PDS の getRecord) を通す。
 *
 * - `records` は collection の末尾 (`world.npcs` → `npcs`) をキーにした値。無ければ 400 RecordNotFound。
 * - `failRecord` が値を返した collection は、その Response を返す (Error なら fetch が reject)。
 * - plc / 管理者の PDS 以外の要求は `other` に渡す (省略時は 404)。
 * - 返り値は getRecord を受けた PDS の origin の列 (どこに聞いたか)。
 */
import { vi } from 'vitest';
import { clearRepoReadCache } from '../repo-read';

export const ADMIN_PDS = 'https://admin-pds.test';
/** getRecord の出力検査 (lexicon) を通る本物の形の CID。 */
const CID = 'bafyreiedgodpuswnzr64ml5fms3af6hb4lwfdqhmqpsjzs4kj7umqkcpqa';

export function serveAdminPds(
  adminDid: string,
  records: Record<string, unknown>,
  opts: { failRecord?: (collection: string) => Response | Error | undefined; other?: (url: string) => Promise<Response> } = {},
): string[] {
  // repo-read は PDS ごとに AtpAgent をキャッシュし、AtpAgent は作った時点の fetch を握る。
  clearRepoReadCache();
  const reads: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    const raw = input instanceof Request ? input.url : String(input);
    const url = new URL(raw, 'http://web.test');
    if (url.hostname === 'plc.directory') {
      return Response.json({ id: adminDid, service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: ADMIN_PDS }] });
    }
    if (url.origin === ADMIN_PDS && url.pathname === '/xrpc/com.atproto.repo.getRecord') {
      reads.push(url.origin);
      const collection = url.searchParams.get('collection') ?? '';
      const fail = opts.failRecord?.(collection);
      if (fail instanceof Error) throw fail;
      if (fail) return fail;
      const value = records[collection.slice(collection.lastIndexOf('.') + 1)];
      return value
        ? Response.json({ uri: `at://${adminDid}/${collection}/self`, cid: CID, value })
        : Response.json({ error: 'RecordNotFound', message: `Could not locate record: ${collection}` }, { status: 400 });
    }
    return opts.other ? opts.other(raw) : new Response('{}', { status: 404 });
  }));
  return reads;
}
