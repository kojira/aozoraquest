/**
 * 装備を なんでも屋に うる (店のひきとり。D-GEAR-SELL-001)。値段は core の gearSellPrice の 1 か所。
 * - 街の店でだけ (shopAt)。いくつか まとめて うれる。持っていない品・うれない品・そうび中の品が 1 つでも混ざれば全部断る
 * - 同じ rkey は 1 回だけ (shopOps)。パワーはサーバーが足す
 * router.ts からは handleShopSellGearRoute を 1 行で呼ぶ。
 */
import { EQUIPMENT_BY_ID, LXM, gearKey, gearSellable, overWorn } from '@aozoraquest/core';
import { readModifyWriteInPlace, type GameState, type GameStateEnv } from './game-state';
import { ShopError, alreadyDone, assertRkey, shopAt, withOp, type ShopResult } from './shop';
import { wearersOf } from './party-gear';
import { verifyServiceAuth, ServiceAuthError } from './service-auth';
import { ensureAuthoredWorld, type WorldAuthoringEnv } from './world-authoring';
import { migrateInitState, type ResolverEnv } from './battle-resolver';
import { verifyPosition } from './world-token';

type Pos = { x: number; y: number; mapId?: string };

/** 1 回に うれる数 (もちものの上限と同じ)。 */
export const MAX_SELL_GEAR = 100;

export async function shopSellGear(
  env: GameStateEnv,
  did: string,
  input: { rkeys: string[]; rkey: string; pos?: Pos },
  now: number,
  init?: (did: string, nowIso: string) => Promise<GameState>,
): Promise<ShopResult> {
  assertRkey(input.rkey);
  const targets = new Set(input.rkeys);
  if (!input.rkeys.length || input.rkeys.length > MAX_SELL_GEAR) throw new ShopError('個体の指定が不正', 400);
  if (targets.size !== input.rkeys.length) throw new ShopError('個体の指定が重複している', 400);
  const opKey = `sellGear:${input.rkey}`;
  let powerGained = 0;
  let duplicate = false;
  const next = await readModifyWriteInPlace(env, did, (cur) => {
    if (alreadyDone(cur, opKey)) { duplicate = true; return cur; }
    duplicate = false;
    shopAt(cur, input.pos); // 街の外では ひきとってもらえない
    const owned = cur.pieces ?? [];
    let gained = 0;
    for (const r of targets) {
      const piece = owned.find((p) => p.rkey === r);
      if (!piece) throw new ShopError('その品を もっていない', 400, 'not_owned');
      const def = EQUIPMENT_BY_ID[piece.itemId];
      if (!def) throw new ShopError('その品は無い', 400, 'unknown_item');
      const ok = gearSellable(def, piece.level);
      if (!ok.ok) throw new ShopError(ok.reason === 'no_value' ? 'その品は ひきとれない' : 'その品は うれない', 400, ok.reason);
      gained += ok.price;
    }
    const rest = owned.filter((p) => !targets.has(p.rkey));
    // 主人公・仲間が着ているぶんを残りで賄えないなら断る (forge・discard・出品と同じ overWorn)。
    const short = overWorn(wearersOf(cur), rest);
    if (owned.some((p) => targets.has(p.rkey) && short.includes(gearKey(p.itemId, p.level)))) {
      throw new ShopError('そうび中の品は うれない。さきに はずしてほしい', 400, 'equipped');
    }
    powerGained = gained;
    return { ...cur, power: cur.power + gained, pieces: rest, shopOps: withOp(cur, opKey) };
  }, init ? { now, init } : { now });
  return { power: next.power, materials: next.materials, powerGained: duplicate ? 0 : powerGained, duplicate, pieces: next.pieces ?? [] };
}

/** `POST /api/shop/sell-gear {rkeys, rkey, token}`。この道でなければ null。 */
export async function handleShopSellGearRoute(req: Request, url: URL, env: ResolverEnv & WorldAuthoringEnv & { WORKER_DID?: string }, now: number, ns: string, respond: (body: unknown, status?: number) => Response, onError: (e: unknown) => Response): Promise<Response | null> {
  if (req.method !== 'POST' || url.pathname !== '/api/shop/sell-gear') return null;
  const token = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!token) return respond({ error: 'missing_token' }, 401);
  let did: string;
  try {
    ({ iss: did } = await verifyServiceAuth(token, { audience: env.WORKER_DID ?? 'did:web:edge.aozoraquest.app', lxm: LXM.shopSellGear }));
  } catch (e) {
    return respond({ error: 'unauthorized', reason: e instanceof ServiceAuthError ? e.message : 'verify_failed' }, 401);
  }
  const body = (await req.json().catch(() => ({}))) as { rkeys?: unknown; rkey?: unknown; token?: unknown };
  const rkeys = Array.isArray(body.rkeys) && body.rkeys.every((v) => typeof v === 'string') ? (body.rkeys as string[]) : null;
  if (!rkeys || typeof body.rkey !== 'string') return respond({ error: 'bad_request' }, 400);
  try {
    await ensureAuthoredWorld(env, now); // 装備の定義は world.items、交換の品は world.shops、店のマスは world.interiors
    const pos = positionOf(env, body.token, did, now);
    return respond(await shopSellGear(env, did, { rkeys, rkey: body.rkey, ...(pos ? { pos } : {}) }, now, (d, iso) => migrateInitState(d, iso, ns)));
  } catch (e) {
    return e instanceof ShopError ? respond({ error: e.code ?? 'shop_error', message: e.message }, e.status) : onError(e);
  }
}

function positionOf(env: Parameters<typeof verifyPosition>[0], token: unknown, did: string, now: number): Pos | undefined {
  if (typeof token !== 'string' || !token) return undefined;
  try {
    const c = verifyPosition(env, token, did, now);
    return { x: c.x, y: c.y, ...(c.mapId ? { mapId: c.mapId } : {}) };
  } catch {
    return undefined;
  }
}
