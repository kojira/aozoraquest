/**
 * 戦いの記録 (battleGuard) の乱数の種を、記録に書かずにサーバーで作り直す (D-SEED-SECRET-001, #1088)。
 *
 * 記録はサーバーのアカウントの PDS にあり、`getRecord` で誰でも読める。ターンの結果は state・コマンド・
 * ターンの種で決まるので、種が書いてあると遊ぶ人が全部のコマンドを手元で試して選べる (#348 の先読み)。
 * そこで記録には遭遇で引いた `seedNonce` だけを書き、種はサーバー秘密との HMAC (world-token の
 * battleGuardSeed) で作る。ターンの種は battleId・nonce・ターン番号で決まり、同じ記録からはいつも同じ。
 *
 * 記録を書く・読むのは battle-guard.ts だけで、そこから必ず withoutGuardSeeds / withGuardSeeds を通す。
 * 前の形の記録 (nonce が無く種が書いてある) は nonce を空として作り直す。書いてある種は使わない。
 */
import type { BattleGuard } from './battle-guard';
import { battleGuardSeed, type WorldTokenEnv } from './world-token';

/** 記録に書く形 (種が無い)。 */
export type UnseededGuard<S, St> = Omit<BattleGuard<S, St>, 'pendingTurnSeed'>;

/** 遭遇で 1 回引く nonce (128bit)。 */
export function newSeedNonce(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** そのターンの種。ガードを組む側 (遭遇・ターンを進めるとき) も、読んだ記録もこれで決める。 */
export function guardTurnSeed(env: WorldTokenEnv, battleId: string, nonce: string, turn: number): number {
  return battleGuardSeed(env, battleId, nonce, turn);
}

/** 記録に書く前に種を外す (pendingTurnSeed と state.seed)。 */
export function withoutGuardSeeds<S, St>(guard: BattleGuard<S, St>): UnseededGuard<S, St> {
  const { pendingTurnSeed: _p, ...rest } = guard;
  if (!rest.state || typeof rest.state !== 'object') return rest;
  const { seed: _s, ...state } = rest.state as St & { seed?: unknown };
  return { ...rest, state: state as St };
}

/** 読んだ記録に種を作って戻す。記録に書いてある種 (前の形) は使わない。 */
export function withGuardSeeds<S, St>(env: WorldTokenEnv, guard: Omit<UnseededGuard<S, St>, 'seedNonce'> & { seedNonce?: string }): BattleGuard<S, St> {
  const nonce = guard.seedNonce ?? '';
  const state = guard.state && typeof guard.state === 'object' ? { ...guard.state, seed: battleGuardSeed(env, guard.battleId, nonce) } : guard.state;
  return { ...guard, seedNonce: nonce, state, pendingTurnSeed: guardTurnSeed(env, guard.battleId, nonce, guard.turn) };
}
