/**
 * 戦いの記録 (battleGuard) を消すときの競合 (D-GUARD-DELETE-001, #1125)。
 * PDS は、もう無い記録を swapRecord 付きで消すと 200 {} (commit なし) を返す。
 * - 決着のターンを同時に 2 回送っても、報酬は 1 回だけ (後のほうは 409)
 * - そらのはね・リセットは消すのが目的なので、読んだ後に消えていても通す
 */
import { describe, it, expect, afterEach } from 'vitest';
import { sealEncounter, handleTeleport, handleTurn, handleReset } from '../src/battle-resolver';
import { worldOverlay } from '@aozoraquest/core';
import type { GameState } from '../src/game-state';
import { DIAG, GS, makeEnv, NOW, resolverMock, USER } from './support/resolver-env';

describe('戦いの記録を消すときの競合 (#1125)', () => {
  const orig = globalThis.fetch;
  afterEach(() => { globalThis.fetch = orig; });

  // #1125: 決着のターンを同時に 2 回送る (2 本の指・2 つのタブ)。2 つとも記録を読んでから消しに行くと、
  // 後の削除は「もう無い記録」を消すことになり、本物の PDS は 200 {} を返す。報酬は 1 回だけ。
  it('決着のターンを同時に 2 回送っても、報酬が入るのは 1 回だけ (後のほうは 409)', async () => {
    for (let seed = 1; seed < 400; seed++) {
      const env = await makeEnv();
      const m = resolverMock({ diagnosis: DIAG, gameState: GS({ power: 5 }) });
      globalThis.fetch = m.fn;
      const enc = await sealEncounter(env, USER, GS({ power: 5 }), 5, 5, seed, NOW);
      // 決着の直前まで進める (1 ターン先を試すため、ガードの中身を保存して戻す)。
      let turn = 0;
      for (; turn < 40; turn++) {
        const saved = new Map(m.store);
        const r = await handleTurn(env, USER, enc.battleId, turn, 'attack', NOW);
        if (r.outcome !== 'ongoing') { m.store.clear(); for (const [k, v] of saved) m.store.set(k, v); break; }
      }
      if (turn >= 40) continue;
      // 2 つのリクエストが両方とも記録を読み終えてから書きに行くよう、読みの返事をそろえる。
      let reads = 0;
      let release!: () => void;
      const bothRead = new Promise<void>((r) => { release = r; });
      globalThis.fetch = (async (url: string, init?: RequestInit) => {
        const res = await m.fn(url, init);
        if (url.includes('getRecord') && new URL(url).searchParams.get('collection') === 'app.aozoraquest.battleGuard') {
          if (++reads === 2) release();
          await bothRead;
        }
        return res;
      }) as unknown as typeof fetch;
      const before = (m.store.get('gs')!.value as GameState);
      const results = await Promise.allSettled([
        handleTurn(env, USER, enc.battleId, turn, 'attack', NOW),
        handleTurn(env, USER, enc.battleId, turn, 'attack', NOW),
      ]);
      const ok = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
      expect(ok).toHaveLength(1);
      expect(rejected[0]!.reason).toMatchObject({ status: 409 });
      const after = (m.store.get('gs')!.value as GameState);
      if ((ok[0] as PromiseFulfilledResult<{ outcome: string }>).value.outcome === 'win') expect(after.power).toBe(before.power - 1); // 1 戦ぶんだけ
      return;
    }
    throw new Error('決着する戦闘を作れなかった');
  });

  // #1125 レビュー: そらのはね・リセットは記録を消すこと自体が目的。読んだ後に消えていても 500 にしない。
  it('そらのはね・リセット: 読んだ後にガードが消えていても通る (消すのが目的なので)', async () => {
    const env = await makeEnv();
    const m = resolverMock({ diagnosis: DIAG, gameState: GS({ materials: { 'sky-feather': 2 } }) });
    const vanishing = (async (url: string, init?: RequestInit) => {
      const res = await m.fn(url, init);
      // ガードを読んだ直後に、別のリクエストが消した。
      if (url.includes('getRecord') && new URL(url).searchParams.get('collection') === 'app.aozoraquest.battleGuard') m.store.delete('guard');
      return res;
    }) as unknown as typeof fetch;
    globalThis.fetch = m.fn;
    await sealEncounter(env, USER, GS(), 5, 5, 12345, NOW);
    expect(m.store.has('guard')).toBe(true);
    globalThis.fetch = vanishing;
    const town = worldOverlay().spawn;
    await expect(handleTeleport(env, USER, town.x, town.y, NOW)).resolves.toMatchObject({ x: town.x, y: town.y });
    globalThis.fetch = m.fn;
    await sealEncounter(env, USER, GS(), 5, 5, 12345, NOW);
    globalThis.fetch = vanishing;
    await expect(handleReset(env, USER, NOW)).resolves.toEqual({ ok: true });
    expect(m.store.has('gs')).toBe(false);
  });

});
