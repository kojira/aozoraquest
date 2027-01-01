/**
 * 位置トークンから「いまの位置」を決める (D-DEVPLAY-BUGS-004 M-R7)。移動と しらべる が使う。
 *
 * 署名は 10 分で切れる。切れたとき黙って保存の位置から動かすと、止まっていただけの人が遠くへ飛んだ。
 * そこで切れた署名は、次をすべて満たすときだけ続きに使い、その位置を state に書く:
 *   - 署名と DID が正しく、発行から POSITION_RESUME_MAX_SEC 以内
 *   - 発行より前に位置が書かれたきり (負けて町へ戻る・扉・宿などがあれば、もう古い。同じ秒も前後が分からないので古いとみなす)
 * 書くと位置の時刻が進むので、**それより前に発行された切れた署名は全部使えなくなる** (続けられるのは 1 回)。
 * 満たさないとき・書けなかったときは、保存の位置を resynced つきで返す。呼び出し側は動かさずに画面へ知らせる。
 */
import { WORLD_MAP_ID } from '@aozoraquest/core';
import { positionWrittenAt, readModifyWrite, readState, type GameState, type GameStateEnv } from './game-state';
import { expiredPosition, verifyPosition, type PositionClaim, type WorldTokenEnv } from './world-token';

export interface CurrentPosition { mapId: string; x: number; y: number; counter: number; resynced: boolean }

type Init = (did: string, nowIso: string) => Promise<GameState>;

const samePlace = (s: GameState, c: PositionClaim) => s.x === c.x && s.y === c.y && (s.mapId ?? WORLD_MAP_ID) === (c.mapId ?? WORLD_MAP_ID);

export async function currentPosition(env: GameStateEnv & WorldTokenEnv, did: string, token: string | undefined, now: number, init: Init): Promise<CurrentPosition> {
  const at = (p: { mapId?: string | undefined; x: number; y: number }, counter: number, resynced: boolean): CurrentPosition =>
    ({ mapId: p.mapId ?? WORLD_MAP_ID, x: p.x, y: p.y, counter, resynced });
  if (token) {
    try {
      const claim = verifyPosition(env, token, did, now);
      return at(claim, claim.counter, false);
    } catch { /* 切れた・壊れた署名は下で見る */ }
    const claim = expiredPosition(env, token, did, now);
    if (claim) {
      const state = await readModifyWrite(env, did, (cur) => {
        // 時刻が読めない state は「書かれていない」と言い切れないので続けない。
        if (samePlace(cur, claim) || !(positionWrittenAt(cur) < claim.iat * 1000)) return cur;
        return { ...cur, mapId: claim.mapId === WORLD_MAP_ID ? undefined : claim.mapId, x: claim.x, y: claim.y };
        // 1 秒前にするのは、この直後に出す署名 (iat = now) を「同じ秒」で古いとみなさないため。切れた署名はどれもこれより 10 分近く古い。
      }, { now, init, positionAt: new Date((now - 1) * 1000).toISOString() }).catch(async (e: unknown) => {
        // 書けないあいだ歩けないままにしない。位置は認めず、読めた保存の位置から続けてもらう。
        console.error('position resume failed (保存の位置に合わせる)', e);
        const saved = await readState(env, did);
        if (!saved) throw e;
        return saved.state;
      });
      return samePlace(state, claim) ? at(claim, claim.counter, false) : at(state, 0, true);
    }
  }
  const state = (await readState(env, did))?.state ?? (await init(did, new Date(now * 1000).toISOString()));
  // トークンなし (開いた直後) は画面も保存の位置から始まるので、知らせずそのまま動かす。
  return at(state, 0, !!token);
}
