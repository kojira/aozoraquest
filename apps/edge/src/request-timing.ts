/**
 * 1 リクエストの中で外部往復 (PDS の読み書き・PLC・kuda・KV) にかかった時間を測り、
 * 応答の `Server-Timing` に載せる (D-MOVE-PERF-001)。
 *
 * 測る区間は呼び出し側の関数の中で `timed(name, fn)` を通すだけ。リクエストごとの記録は
 * AsyncLocalStorage に置くので、並行するリクエストの区間は混ざらない。リクエストの外
 * (cron・テストの直呼び) では何も記録せず、そのまま値を返す。
 * 同じ名前は合計時間と回数 (desc) にまとめる。並行に走った区間の合計は経過時間より長くなりうる。
 */
import { AsyncLocalStorage } from 'node:async_hooks';

interface Span { dur: number; count: number }

const store = new AsyncLocalStorage<Map<string, Span>>();

/** `fn` にかかった時間を、いまのリクエストの `name` の区間に足す。 */
export async function timed<T>(name: string, fn: () => Promise<T> | T): Promise<T> {
  const spans = store.getStore();
  if (!spans) return fn();
  const t0 = performance.now();
  try {
    return await fn();
  } finally {
    const span = spans.get(name) ?? { dur: 0, count: 0 };
    span.dur += performance.now() - t0;
    span.count += 1;
    spans.set(name, span);
  }
}

/** `handle` の応答に、その間に測った区間と全体 (total) の `Server-Timing` を付ける。 */
export async function withRequestTiming(handle: () => Promise<Response>): Promise<Response> {
  const spans = new Map<string, Span>();
  const t0 = performance.now();
  const res = await store.run(spans, handle);
  const parts = [...spans].map(([name, s]) => `${name};dur=${s.dur.toFixed(1)};desc="${s.count}"`);
  parts.push(`total;dur=${(performance.now() - t0).toFixed(1)}`);
  const headers = new Headers(res.headers);
  headers.set('server-timing', parts.join(', '));
  // ブラウザの fetch から読めるように (CORS)。
  headers.set('access-control-expose-headers', 'server-timing');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}
