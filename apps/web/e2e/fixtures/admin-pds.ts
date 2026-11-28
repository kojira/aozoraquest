// Test entry only: 管理者の repo は DID → PDS を引いて無認証で読む (D-PDS-READ-001)。
// ページの fetch のうち、PLC の解決と管理者の PDS への getRecord だけを、その fixture の PDS の口 (`endpoint`) へ回す。
// ほかの要求はそのまま (外部への要求は spec の page.route が止める)。
import { PLC_DIRECTORY_URL } from '../../src/lib/atproto-endpoints';

const ADMIN_PDS = 'https://admin-pds.fixture.invalid';

export function serveAdminPdsFrom(endpoint: string): void {
  const original = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    if (url.href.startsWith(`${PLC_DIRECTORY_URL}/`)) {
      const did = decodeURIComponent(url.pathname.slice(1));
      return Response.json({ id: did, service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: ADMIN_PDS }] });
    }
    if (url.origin === ADMIN_PDS && url.pathname === '/xrpc/com.atproto.repo.getRecord') {
      const params = Object.fromEntries(url.searchParams);
      const response = await original(endpoint, { method: 'POST', body: JSON.stringify({ op: 'get', params }) });
      const data = await response.json() as { value?: unknown; error?: string; message?: string };
      // fixture の cid は本物の CID ではない (getRecord の出力検査で落ちる) ので返さない。
      return response.ok
        ? Response.json({ uri: `at://${params.repo}/${params.collection}/${params.rkey}`, value: data.value })
        : Response.json({ error: data.error ?? 'InternalServerError', message: data.message ?? data.error ?? 'fixture' }, { status: response.status });
    }
    return original(input, init);
  };
}
