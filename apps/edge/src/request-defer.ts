/**
 * 応答を返した後に続けてよい仕事を、そのリクエストの `ctx.waitUntil` に載せる (D-MOVE-PERF-001)。
 *
 * 遭遇の戦いの記録 (battleGuard) の書き込みのように、結果を待たずに応答してよいものに使う。
 * `index.ts` が全リクエストを `withDeferredWork` で包む。リクエストの外 (テストの直呼び・cron) では
 * `defer` は false を返すので、呼び出し側はその場で待つ (今までと同じ動き)。
 */
import { AsyncLocalStorage } from 'node:async_hooks';

const store = new AsyncLocalStorage<(p: Promise<unknown>) => void>();

/** `handle` の中で `defer` した仕事を `waitUntil` に渡す。 */
export function withDeferredWork<T>(waitUntil: (p: Promise<unknown>) => void, handle: () => T): T {
  return store.run(waitUntil, handle);
}

/** いまリクエストの中か (応答の後に仕事を続けられるか)。 */
export function canDefer(): boolean {
  return store.getStore() !== undefined;
}

/** 応答の後も `work` を最後まで走らせる。載せられた (リクエストの中) なら true。 */
export function defer(work: Promise<unknown>): boolean {
  const waitUntil = store.getStore();
  if (!waitUntil) return false;
  waitUntil(work);
  return true;
}
