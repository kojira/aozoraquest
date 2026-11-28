/**
 * 遭遇で使う診断 (職・素ステ・handle) を isolate の中で少しだけ覚えておく (D-MOVE-PERF-001)。
 *
 * 診断はユーザーの PDS にあり、読むには DID 文書 (PLC) とその PDS への往復が要る。dev の実測で
 * 遭遇の 1 歩の 100〜550ms がこの読みだった。診断が変わるのは診断し直したときだけなので、
 * 歩いている間に裏で読んでおき (`warmDiagnosis`)、遭遇ではそれを使う。
 *
 * - FRESH_MS より新しければそのまま使う。
 * - それより古ければ使いつつ裏で読み直す。MAX_AGE_MS を過ぎたもの・無いものは読み終えるまで待つ。
 * - 覚えた値は読んだときの fetch と組にする (テストが fetch を差し替えると別の値として扱う)。
 * DID 文書は service-auth の resolveDidDocument のキャッシュ (10 分) をそのまま使う。
 */
import { readDiagnosis } from './battle-resolver';
import { canDefer, defer } from './request-defer';

type Diagnosis = Awaited<ReturnType<typeof readDiagnosis>>;

/** これより新しい値は読み直さない。 */
const FRESH_MS = 30_000;
/** これより古い値は使わない (読み終えるまで待つ)。 */
const MAX_AGE_MS = 10 * 60_000;

interface Entry { value: Diagnosis; at: number; fetchRef: typeof fetch }
const cache = new Map<string, Entry>();
const loading = new Map<string, Promise<Diagnosis>>();

const keyOf = (did: string, ns: string) => `${ns} ${did}`;

function load(did: string, ns: string, fetchImpl?: typeof fetch): Promise<Diagnosis> {
  const key = keyOf(did, ns);
  const running = loading.get(key);
  if (running) return running;
  const fetchRef = fetchImpl ?? globalThis.fetch;
  const p = readDiagnosis(did, ns, fetchImpl)
    .then((value) => { cache.set(key, { value, at: Date.now(), fetchRef }); return value; })
    .finally(() => loading.delete(key));
  loading.set(key, p);
  return p;
}

function usable(did: string, ns: string, fetchImpl?: typeof fetch): Entry | undefined {
  const hit = cache.get(keyOf(did, ns));
  return hit && hit.fetchRef === (fetchImpl ?? globalThis.fetch) ? hit : undefined;
}

/** 遭遇で使う診断。覚えていればすぐ返し、古ければ裏で読み直す。 */
export async function cachedDiagnosis(did: string, ns: string, fetchImpl?: typeof fetch): Promise<Diagnosis> {
  const hit = usable(did, ns, fetchImpl);
  const age = hit ? Date.now() - hit.at : Infinity;
  if (!hit || age > MAX_AGE_MS) return load(did, ns, fetchImpl);
  if (age > FRESH_MS) defer(load(did, ns, fetchImpl).catch((e) => console.warn('diagnosis refresh failed', e)));
  return hit.value;
}

/** 歩くたびに呼ぶ。覚えていない・古ければ、応答の後に読んでおく (リクエストの外では何もしない)。 */
export function warmDiagnosis(did: string, ns: string, fetchImpl?: typeof fetch): void {
  if (!canDefer()) return;
  const hit = usable(did, ns, fetchImpl);
  if (hit && Date.now() - hit.at <= FRESH_MS) return;
  if (loading.has(keyOf(did, ns))) return;
  defer(load(did, ns, fetchImpl).catch((e) => console.warn('diagnosis warm failed', e)));
}
