/**
 * 遭遇で使う診断は 30 秒以内に読んだものだけ使う (D-MOVE-PERF-002, #1089)。
 * 古い値を使うと、診断し直した後 (見習い → 職・職を変えた) に前の職で戦闘が封じられ、
 * 勝ったときの職の経験値も前の職に入る。
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { cachedDiagnosis } from '../src/diagnosis-cache';

const USER = 'did:plc:rediagnose';

function userPds() {
  let archetype = 'warrior';
  const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
  const fn = (async (url: string) => {
    if (url.includes('plc.directory')) return json({ id: USER, alsoKnownAs: ['at://re.example'], service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://user-pds.example' }] });
    return json({ uri: 'x', cid: 'd', value: { archetype, rpgStats: { atk: 30, def: 25, agi: 15, int: 15, luk: 15 } } });
  }) as unknown as typeof fetch;
  return { fn, rediagnose: (a: string) => { archetype = a; } };
}

describe('診断のキャッシュ (D-MOVE-PERF-002)', () => {
  const orig = globalThis.fetch;
  afterEach(() => { vi.useRealTimers(); globalThis.fetch = orig; });

  it('30 秒より古い値は使わず、読み直した値で遭遇する', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const u = userPds();
    globalThis.fetch = u.fn;
    expect((await cachedDiagnosis(USER, 'app.aozoraquest')).archetype).toBe('warrior');
    u.rediagnose('mage');
    vi.setSystemTime(Date.now() + 10_000);
    expect((await cachedDiagnosis(USER, 'app.aozoraquest')).archetype).toBe('warrior'); // 30 秒以内は覚えた値
    vi.setSystemTime(Date.now() + 25_000);
    expect((await cachedDiagnosis(USER, 'app.aozoraquest')).archetype).toBe('mage');
  });
});
