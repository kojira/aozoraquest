/**
 * 管理者の世界は**管理者の PDS** から読む (D-PDS-READ-001, #1068)。
 *
 * PDS は他人の repo を返すとは限らない。bsky.social と、管理者と同じ PDS は返すが、別の PDS は
 * 400 RecordNotFound を返す。ログインした人の PDS に聞くと、管理者と別の PDS の人だけ
 * 「はじめの場面が出ない・街の中が森・モンスターが出ない」世界になっていた。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { allNpcs, scenarioEvents, setGameQuests, setNpcs, setScenario, worldMapTiles } from '@aozoraquest/core';
import { starterTownNpcs, starterTownQuests, starterTownScenario } from '@aozoraquest/core/src/__tests__/helpers/starter-town-fixture';
import { AuthoredWorldLoadError, loadAuthoredWorld } from './world-authoring';
import { ADMIN_PDS, serveAdminPds } from './__tests__/admin-pds-stub';

const ADMIN = 'did:plc:admin';
const PLAYER_PDS = 'https://player-pds.test';

/** プレイヤーの PDS は他人の repo を返さない (実際の lionsmane と同じ 400 RecordNotFound)。 */
const playerPdsRefusesForeignRepos = async (url: string) => {
  if (url.startsWith(PLAYER_PDS)) {
    playerReads.push(url);
    return Response.json({ error: 'RecordNotFound', message: 'Could not locate record' }, { status: 400 });
  }
  return new Response('{}', { status: 404 }); // edge の admin-cache (last-good 無し)
};
let playerReads: string[] = [];

describe('loadAuthoredWorld: 管理者の世界は管理者の PDS から読む (D-PDS-READ-001)', () => {
  beforeEach(() => { vi.stubEnv('VITE_ADMIN_DIDS', ADMIN); playerReads = []; setNpcs(null); setScenario(null); setGameQuests(null); });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); setNpcs(null); setScenario(null); setGameQuests(null); });

  it('自分の PDS が他人の repo を返さなくても、DID から引いた管理者の PDS から読んで適用する', async () => {
    const npcs = starterTownNpcs();
    const reads = serveAdminPds(ADMIN, { npcs: { npcs }, quests: { quests: starterTownQuests() }, scenario: { events: starterTownScenario() } }, { other: playerPdsRefusesForeignRepos });
    await loadAuthoredWorld();
    expect(allNpcs().map((n) => n.id)).toEqual(npcs.map((n) => n.id));
    expect(scenarioEvents()).toEqual(starterTownScenario());
    expect(reads.length).toBeGreaterThan(0);
    expect(reads.every((origin) => origin === ADMIN_PDS)).toBe(true);
    // ログインした人の PDS には 1 回も聞かない
    expect(playerReads).toEqual([]);
  });

  it('ログインした人の agent を受け取らない (読みは管理者の repo だけ)', () => {
    expect(loadAuthoredWorld.length).toBe(0);
  });

  it('管理者の PDS が読めなければ console.error を出して throw する (同梱の地図で黙って続けない)', async () => {
    serveAdminPds(ADMIN, {}, { failRecord: () => Response.json({ error: 'InternalServerError', message: 'upstream' }, { status: 502 }), other: playerPdsRefusesForeignRepos });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(loadAuthoredWorld()).rejects.toBeInstanceOf(AuthoredWorldLoadError);
    expect(error).toHaveBeenCalledWith('[world] admin world load failed', expect.arrayContaining(['map', 'npcs', 'scenario']), expect.anything());
  });

  it('レコードが無いだけ (RecordNotFound) なら throw しない (同梱の地図で始まる)', async () => {
    serveAdminPds(ADMIN, {}, { other: playerPdsRefusesForeignRepos });
    await expect(loadAuthoredWorld()).resolves.toBeUndefined();
    expect(worldMapTiles()).not.toBeNull();
  });
});
