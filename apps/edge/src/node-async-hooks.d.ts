// nodejs_compat (wrangler.toml) で Worker でも使える node:async_hooks の、使う分だけの型。
declare module 'node:async_hooks' {
  export class AsyncLocalStorage<T> {
    getStore(): T | undefined;
    run<R>(store: T, callback: () => R): R;
  }
}
