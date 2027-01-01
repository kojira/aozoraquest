/**
 * 長く止まっていたあとの 1 歩 (D-DEVPLAY-BUGS-004 M-R7)。位置の署名は 10 分で切れる。守ること:
 *   - 止まっていただけの人は、見えている場所から歩き続けられる
 *   - 続きから始められないときは **1 歩も動かさず**保存の位置を返し、resynced で画面に知らせる (黙って飛ばさない)
 *   - 切れた署名は 1 回きり・発行のあとに state が書かれていないときだけ・上限の時間まで (古い場所へ戻る手段にしない)
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BASE_PALETTE, setInteriors, type InteriorMap } from '@aozoraquest/core';
import { handleMove, ResolverError } from '../src/battle-resolver';
import { handleSearch } from '../src/field-search';
import type { GameState } from '../src/game-state';
import { SEARCH_POWER_COST } from '../src/shop';
import { POSITION_RESUME_MAX_SEC, POSITION_TOKEN_TTL_SEC, signPosition, verifyPosition } from '../src/world-token';
import { DIAG, GS, NOW, USER, makeEnv, resolverMock } from './support/resolver-env';

const CAVE = 'cave-idle';
const cave: InteriorMap = { id: CAVE, name: 'ほらあな', size: 12, tiles: new Uint8Array(144).fill(BASE_PALETTE.indexOf('plains')), tier: 0 } as InteriorMap;
const iso = (sec: number) => new Date(sec * 1000).toISOString();
const SAVED = { mapId: CAVE, x: 5, y: 9 };
const IDLE = POSITION_TOKEN_TTL_SEC + 120;

describe('位置の署名が切れたあとの移動', () => {
  const orig = globalThis.fetch;
  beforeEach(() => setInteriors([cave], null));
  afterEach(() => { globalThis.fetch = orig; setInteriors(null, null); });

  /** NOW に (x,y) で署名をもらい、state は savedAt に保存の位置で書かれている。 */
  async function world(savedAt: number, over: Partial<GameState> = {}, serverTokenTtl?: number) {
    const env = await makeEnv(serverTokenTtl);
    const m = resolverMock({ diagnosis: DIAG, gameState: GS({ ...SAVED, updatedAt: iso(savedAt), ...over }) });
    globalThis.fetch = m.fn;
    const token = (x: number, y: number, iat = NOW) => signPosition(env, { did: USER, mapId: CAVE, x, y, counter: 1, iat });
    return { env, token, cid: () => m.store.get('gs')!.cid, state: () => m.store.get('gs')!.value as GameState };
  }

  it('止まっていただけなら、見えている場所の隣へ進む。その場所を 1 度だけ保存する', async () => {
    const w = await world(NOW - 60);
    const r = await handleMove(w.env, USER, -1, 0, w.token(5, 3), NOW + IDLE);
    expect(r).toMatchObject({ mapId: CAVE, x: 4, y: 3 });
    expect(r.resynced).toBeUndefined();
    expect(w.state()).toMatchObject({ mapId: CAVE, x: 5, y: 3 });
    const saved = w.cid();
    await handleMove(w.env, USER, 1, 0, r.token, NOW + IDLE + 1);
    expect(w.cid()).toBe(saved);
  });

  it('切れた署名で続けられるのは 1 回だけ。別の切れた署名で前の場所へは戻れない', async () => {
    const w = await world(NOW - 60);
    await handleMove(w.env, USER, -1, 0, w.token(5, 3), NOW + IDLE);
    const r = await handleMove(w.env, USER, 1, 0, w.token(9, 9, NOW + 5), NOW + IDLE + 2);
    expect(r).toMatchObject({ mapId: CAVE, x: 5, y: 3, resynced: true });
  });

  it('同じ切れた署名を同時に送っても、続けられるのは 1 つだけ', async () => {
    const w = await world(NOW - 60);
    const rs = await Promise.all([w.token(5, 3), w.token(9, 9)].map((t) => handleMove(w.env, USER, 1, 0, t, NOW + IDLE)));
    expect(rs.filter((r) => !r.resynced)).toHaveLength(1);
  });

  it('署名のあとに state が書かれていたら (負けて町へ戻ったなど) 動かさず、保存の位置を返す', async () => {
    const w = await world(NOW + 30);
    const before = w.cid();
    const r = await handleMove(w.env, USER, -1, 0, w.token(5, 3), NOW + IDLE);
    expect(r).toMatchObject({ ...SAVED, resynced: true });
    expect(r.encounter).toBeUndefined();
    expect(w.cid()).toBe(before);
    expect(verifyPosition(w.env, r.token, USER, NOW + IDLE)).toMatchObject(SAVED);
  });

  it('保存の位置と同じ場所に立っていたなら、state が書かれていてもふつうに進む', async () => {
    const w = await world(NOW + 30);
    const r = await handleMove(w.env, USER, -1, 0, w.token(SAVED.x, SAVED.y), NOW + IDLE);
    expect(r).toMatchObject({ x: SAVED.x - 1, y: SAVED.y });
    expect(r.resynced).toBeUndefined();
  });

  it('上限の時間を過ぎた署名・署名の合わないトークンは、動かさず保存の位置を返す', async () => {
    // 書き込みの鍵はまだ有効。保存に失敗したせいではなく、上限で断っていることを見る。
    const w = await world(NOW - 60, {}, POSITION_RESUME_MAX_SEC * 2);
    const saved = w.cid();
    const late = await handleMove(w.env, USER, -1, 0, w.token(5, 3), NOW + POSITION_RESUME_MAX_SEC + 1);
    expect(late).toMatchObject({ ...SAVED, resynced: true });
    expect(w.cid()).toBe(saved);
    const forged = await handleMove(w.env, USER, -1, 0, `${w.token(5, 3)}x`, NOW + 1);
    expect(forged).toMatchObject({ ...SAVED, resynced: true });
  });

  it('止まっていただけなら しらべられ、そのあとの 1 歩も同じ場所から進む', async () => {
    const w = await world(NOW - 60);
    await handleSearch(w.env, USER, w.token(5, 3), NOW + IDLE);
    expect(w.state()).toMatchObject({ mapId: CAVE, x: 5, y: 3, power: 5 - SEARCH_POWER_COST });
    expect(await handleMove(w.env, USER, -1, 0, w.token(5, 3), NOW + IDLE + 5)).toMatchObject({ x: 4, y: 3 });
  });

  it('続けられない署名で しらべても、見えていない保存の位置は調べない (パワーも減らさない)', async () => {
    const w = await world(NOW + 30);
    await expect(handleSearch(w.env, USER, w.token(5, 3), NOW + IDLE)).rejects.toMatchObject({ status: 409, code: 'position_expired' } satisfies Partial<ResolverError>);
    expect(w.state().power).toBe(5);
  });
});
