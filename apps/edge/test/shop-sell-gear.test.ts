/** D-GEAR-SELL-001: 装備を なんでも屋に うる (shop-sell-gear.ts)。値段は core の gearSellPrice。 */
import { describe, it, expect, afterEach } from 'vitest';
import { EQUIPMENT, EQUIPMENT_BY_ID, LXM, gearSellPrice } from '@aozoraquest/core';
import { shopSellGear } from '../src/shop-sell-gear';
import { handleRequest } from '../src/router';
import { DID, GS, NOW, TOWN, makeEnv, piece, seedGs, serverPds, serviceJwt } from './support/market-env';

const CLUB = 'wp-club';
const SWORD = 'wp-travel-sword';
const PRIZE = EQUIPMENT.find((e) => e.casinoOnly)!.id;

describe('shopSellGear (装備を店に うる)', () => {
  const orig = globalThis.fetch;
  afterEach(() => { globalThis.fetch = orig; });

  it('うると きまりどおりの パワーが入り、品が消える', async () => {
    const env = await makeEnv();
    const pds = serverPds(seedGs(GS({ power: 50, pieces: [piece(1, CLUB, 3), piece(2)] })));
    globalThis.fetch = pds.fn;
    const r = await shopSellGear(env, DID, { rkeys: ['p1'], rkey: 'S1' }, NOW);
    const price = gearSellPrice(EQUIPMENT_BY_ID[CLUB]!, 3);
    expect(price).toBe(3);
    expect(r.powerGained).toBe(price);
    expect(pds.gs().power).toBe(50 + price);
    expect(pds.gs().pieces!.map((p) => p.rkey)).toEqual(['p2']);
  });

  it('まとめて うると合計が入る', async () => {
    const env = await makeEnv();
    const pds = serverPds(seedGs(GS({ power: 10, pieces: [piece(1, CLUB, 0), piece(2, SWORD, 5), piece(3, SWORD, 10), piece(4)] })));
    globalThis.fetch = pds.fn;
    const r = await shopSellGear(env, DID, { rkeys: ['p1', 'p2', 'p3'], rkey: 'S2' }, NOW);
    const sum = gearSellPrice(EQUIPMENT_BY_ID[CLUB]!, 0) + gearSellPrice(EQUIPMENT_BY_ID[SWORD]!, 5) + gearSellPrice(EQUIPMENT_BY_ID[SWORD]!, 10);
    expect(sum).toBe(2 + 6 + 8);
    expect(r.powerGained).toBe(sum);
    expect(pds.gs().power).toBe(10 + sum);
    expect(pds.gs().pieces!.map((p) => p.rkey)).toEqual(['p4']);
  });

  it('同じ rkey の 2 回目は 二重に払わない', async () => {
    const env = await makeEnv();
    const pds = serverPds(seedGs(GS({ power: 10, pieces: [piece(1, CLUB, 0), piece(2, CLUB, 0)] })));
    globalThis.fetch = pds.fn;
    await shopSellGear(env, DID, { rkeys: ['p1'], rkey: 'S3' }, NOW);
    const again = await shopSellGear(env, DID, { rkeys: ['p1'], rkey: 'S3' }, NOW);
    expect(again.duplicate).toBe(true);
    expect(again.powerGained).toBe(0);
    expect(pds.gs().power).toBe(10 + 2);
    expect(pds.gs().pieces!.map((p) => p.rkey)).toEqual(['p2']);
  });

  it('主人公・仲間の そうび中の品は断る (1 つでも混ざれば全部断る)', async () => {
    const env = await makeEnv();
    let pds = serverPds(seedGs(GS({ pieces: [piece(1, CLUB, 0), piece(2, SWORD, 0)], gearSel: { weapon: { id: CLUB, level: 0 } } })));
    globalThis.fetch = pds.fn;
    await expect(shopSellGear(env, DID, { rkeys: ['p2', 'p1'], rkey: 'S4' }, NOW)).rejects.toMatchObject({ status: 400, code: 'equipped' });
    expect(pds.gs().pieces).toHaveLength(2);
    expect(pds.gs().power).toBe(50);
    pds = serverPds(seedGs(GS({ pieces: [piece(1, CLUB, 0)], party: { ids: ['r1'], gear: { r1: { weapon: { id: CLUB, level: 0 } } } } })));
    globalThis.fetch = pds.fn;
    await expect(shopSellGear(env, DID, { rkeys: ['p1'], rkey: 'S5' }, NOW)).rejects.toMatchObject({ code: 'equipped' });
    // 同じ品が 2 つあれば、着ていない 1 つは うれる
    pds = serverPds(seedGs(GS({ pieces: [piece(1, CLUB, 0), piece(2, CLUB, 0)], gearSel: { weapon: { id: CLUB, level: 0 } } })));
    globalThis.fetch = pds.fn;
    await shopSellGear(env, DID, { rkeys: ['p2'], rkey: 'S6' }, NOW);
    expect(pds.gs().pieces!.map((p) => p.rkey)).toEqual(['p1']);
  });

  it('カジノの景品・貴重な装備・持っていない品は断る。街の外でも断る', async () => {
    const env = await makeEnv();
    const precious = EQUIPMENT.find((e) => e.precious);
    const pieces = [piece(1, CLUB, 0), piece(2, PRIZE, 0), ...(precious ? [piece(3, precious.id, 0)] : [])];
    let pds = serverPds(seedGs(GS({ pieces })));
    globalThis.fetch = pds.fn;
    await expect(shopSellGear(env, DID, { rkeys: ['p1', 'p2'], rkey: 'S7' }, NOW)).rejects.toMatchObject({ code: 'casino' });
    if (precious) await expect(shopSellGear(env, DID, { rkeys: ['p3'], rkey: 'S8' }, NOW)).rejects.toMatchObject({ code: 'precious' });
    await expect(shopSellGear(env, DID, { rkeys: ['zzz'], rkey: 'S9' }, NOW)).rejects.toMatchObject({ code: 'not_owned' });
    expect(pds.gs().pieces).toHaveLength(pieces.length);
    pds = serverPds(seedGs(GS({ pieces, x: TOWN.x + 9, y: TOWN.y + 9 })));
    globalThis.fetch = pds.fn;
    await expect(shopSellGear(env, DID, { rkeys: ['p1'], rkey: 'S10' }, NOW)).rejects.toMatchObject({ code: 'not_in_town' });
  });

  it('POST /api/shop/sell-gear (router から 1 行で届く)', async () => {
    const env = await makeEnv('dev', Math.floor(Date.now() / 1000) + 7200);
    const pds = serverPds(seedGs(GS({ power: 5, pieces: [piece(1, CLUB, 0)] })));
    globalThis.fetch = pds.fn;
    const res = await handleRequest(new Request('https://edge.test/api/shop/sell-gear', {
      method: 'POST', headers: { authorization: `Bearer ${serviceJwt(DID, LXM.shopSellGear)}`, 'content-type': 'application/json' },
      body: JSON.stringify({ rkeys: ['p1'], rkey: 'S11' }),
    }), env);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ power: 7, powerGained: 2, pieces: [] });
  });
});
