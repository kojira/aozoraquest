/**
 * 戦いの記録を isolate が覚えて、ターンごとの読みを省く (D-TURN-PERF-001, #1127)。
 * 速くするぶん、やり直し不可・二重報酬なしを崩さないことを確かめる。
 */
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { sealEncounter, handleTurn, handleTeleport } from '../src/battle-resolver';
import { resetGuardCache } from '../src/battle-guard-cache';
import { worldOverlay } from '@aozoraquest/core';
import { DIAG, GS, makeEnv, NOW, resolverMock, USER } from './support/resolver-env';

const isGuardRead = (url: string) => url.includes('getRecord') && new URL(url).searchParams.get('collection') === 'app.aozoraquest.battleGuard';

/** PDS のふりに、ガードを読んだ回数を数える口を付ける。 */
function counted(m: ReturnType<typeof resolverMock>) {
  const c = { reads: 0 };
  const fn = (async (url: string, init?: RequestInit) => { if (isGuardRead(url)) c.reads++; return m.fn(url, init); }) as unknown as typeof fetch;
  return { c, fn };
}

/** 決着しない (ぼうぎょ) ターンを n 回進めるまで遭遇を探す。 */
async function battleWithTurns(env: Awaited<ReturnType<typeof makeEnv>>, m: ReturnType<typeof resolverMock>, n: number) {
  for (let seed = 1; seed < 200; seed++) {
    const enc = await sealEncounter(env, USER, GS({ power: 5 }), 5, 5, seed, NOW);
    let ok = true;
    for (let t = 0; t < n && ok; t++) ok = (await handleTurn(env, USER, enc.battleId, t, 'guard', NOW)).outcome === 'ongoing';
    if (ok) return enc;
    m.store.delete('guard');
  }
  throw new Error('続く戦闘を作れなかった');
}

describe('戦いの記録を覚えて読みを省く (D-TURN-PERF-001)', () => {
  const orig = globalThis.fetch;
  beforeEach(() => resetGuardCache());
  afterEach(() => { globalThis.fetch = orig; });

  it('同じ isolate で続けて送ると、2 ターン目からは記録を読まない (書くのは毎ターン)', async () => {
    const env = await makeEnv();
    const m = resolverMock({ diagnosis: DIAG, gameState: GS({ power: 5 }) });
    const { c, fn } = counted(m);
    globalThis.fetch = fn;
    const enc = await battleWithTurns(env, m, 1);
    c.reads = 0;
    const cidBefore = m.store.get('guard')!.cid;
    const r = await handleTurn(env, USER, enc.battleId, 1, 'guard', NOW);
    expect(c.reads).toBe(0);
    expect(m.store.get('guard')!.cid).not.toBe(cidBefore); // 書いた (CAS は応答の前)
    expect(r.state.turn).toBe(2);
  });

  it('同じターンを 2 回送ると、覚えていても 2 回目は 409 (やり直しできない)', async () => {
    const env = await makeEnv();
    const m = resolverMock({ diagnosis: DIAG, gameState: GS({ power: 5 }) });
    globalThis.fetch = m.fn;
    const enc = await battleWithTurns(env, m, 1);
    await handleTurn(env, USER, enc.battleId, 1, 'guard', NOW);
    await expect(handleTurn(env, USER, enc.battleId, 1, 'attack', NOW)).rejects.toMatchObject({ status: 409 });
  });

  it('別の isolate がターンを進めていたら、覚えた古い記録では書けず 409・次は PDS を読む', async () => {
    const env = await makeEnv();
    const m = resolverMock({ diagnosis: DIAG, gameState: GS({ power: 5 }) });
    const { c, fn } = counted(m);
    globalThis.fetch = fn;
    const enc = await battleWithTurns(env, m, 1);
    // 別の isolate のふり: 記録を、同じターン番号のまま中身だけ書き換える (cid が変わる)。
    const cur = m.store.get('guard')!;
    m.store.set('guard', { value: cur.value, cid: 'other-isolate' });
    await expect(handleTurn(env, USER, enc.battleId, 1, 'attack', NOW)).rejects.toMatchObject({ status: 409 });
    c.reads = 0;
    const r = await handleTurn(env, USER, enc.battleId, 1, 'guard', NOW); // 覚えたものは捨てたので読んでから進む
    expect(c.reads).toBe(1);
    expect(r.state.turn).toBe(2);
  });

  /** 決着のターン T を探し、T-1 を送り直してこの isolate に「決着の手前 (turn T)」の記録を覚えさせる。 */
  async function primedBeforeFinal() {
    for (let seed = 1; seed < 400; seed++) {
      resetGuardCache();
      const env = await makeEnv();
      const m = resolverMock({ diagnosis: DIAG, gameState: GS({ power: 5 }) });
      globalThis.fetch = m.fn;
      const enc = await sealEncounter(env, USER, GS({ power: 5 }), 5, 5, seed, NOW);
      const snaps: Array<Map<string, { value: unknown; cid: string }>> = [];
      let final = -1;
      for (let t = 0; t < 40; t++) {
        snaps.push(new Map(m.store));
        if ((await handleTurn(env, USER, enc.battleId, t, 'attack', NOW)).outcome !== 'ongoing') { final = t; break; }
      }
      if (final < 1) continue;
      // T-1 の前に戻して送り直す (種は記録から決まるので同じ結果)。書けた記録 (turn T) を覚える。
      resetGuardCache();
      m.store.clear(); for (const [k, v] of snaps[final - 1]!) m.store.set(k, v);
      expect((await handleTurn(env, USER, enc.battleId, final - 1, 'attack', NOW)).outcome).toBe('ongoing');
      return { env, m, enc, final };
    }
    throw new Error('決着する戦闘を作れなかった');
  }

  it('覚えたもので解いた決着のターンは、消す前に PDS を 1 回読み直す (報酬は 1 回)', async () => {
    const { env, m, enc, final } = await primedBeforeFinal();
    const { c, fn } = counted(m);
    globalThis.fetch = fn;
    const r = await handleTurn(env, USER, enc.battleId, final, 'attack', NOW);
    expect(r.outcome).not.toBe('ongoing');
    expect(c.reads).toBe(1); // 解くときは読まず、消す前に 1 回だけ読む
    expect(m.store.has('guard')).toBe(false);
  });

  it('覚えた記録で決着を解いても、そのあいだに記録が消えていたら 409 で報酬は出ない', async () => {
    const { env, m, enc, final } = await primedBeforeFinal();
    m.store.delete('guard'); // 別のリクエストがこの戦闘を終わらせた
    const before = m.store.get('gs')!.value;
    await expect(handleTurn(env, USER, enc.battleId, final, 'attack', NOW)).rejects.toMatchObject({ status: 409 });
    expect(m.store.get('gs')!.value).toEqual(before); // 報酬も持ち物も動かない
  });

  it('覚えた記録で決着を解いても、新しい遭遇に置き換わっていたら 409 で報酬は出ない', async () => {
    const { env, m, enc, final } = await primedBeforeFinal();
    const g = m.store.get('guard')!;
    m.store.set('guard', { value: { ...(g.value as object), battleId: 'b-new' }, cid: 'new-encounter' });
    const before = m.store.get('gs')!.value;
    await expect(handleTurn(env, USER, enc.battleId, final, 'attack', NOW)).rejects.toMatchObject({ status: 409 });
    expect(m.store.get('gs')!.value).toEqual(before);
    expect(m.store.get('guard')!.cid).toBe('new-encounter'); // 新しい遭遇は消さない
  });

  it('そらのはねで記録を消したら、覚えたものも捨てる (古い戦闘のターンは 409)', async () => {
    const env = await makeEnv();
    const m = resolverMock({ diagnosis: DIAG, gameState: GS({ power: 5, materials: { 'sky-feather': 1 } }) });
    globalThis.fetch = m.fn;
    const enc = await battleWithTurns(env, m, 1);
    const town = worldOverlay().spawn;
    await handleTeleport(env, USER, town.x, town.y, NOW);
    await expect(handleTurn(env, USER, enc.battleId, 1, 'attack', NOW)).rejects.toMatchObject({ status: 409 });
  });
});
