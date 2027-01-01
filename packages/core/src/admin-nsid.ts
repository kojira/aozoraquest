/**
 * 管理データと service auth の NSID の唯一の定義 (Refs #718)。
 *
 * - 管理レコード (world.* / config.*) は env で分離する (#716): env が空でなければ
 *   `<root>.dev.*`、空/未設定 (本番) は `<root>.*`。web (VITE_NSID_ENV) と
 *   edge (ADMIN_NSID_ENV) はこの 1 関数で prefix を決める。
 * - scripts/*.mjs は TS を import できないので値を複製し、
 *   apps/edge/test/admin-nsid.test.ts が一致を検査する。
 */

/** 本家の NSID の根。web は fork 用に VITE_NSID_ROOT で差し替えられる。 */
export const AQ_NSID_ROOT = 'app.aozoraquest';

/** 管理者 PDS の world.* レコード名。並びは loadAdminWorld の読み込み順 (characters は先頭。D-CHAR-001)。 */
export const ADMIN_WORLD_RECORDS = ['characters', 'map', 'tileArt', 'monsters', 'monsterArt', 'items', 'casino', 'shops', 'npcs', 'jobs', 'interiors', 'quests', 'scenario', 'story', 'dialogue'] as const;
export type AdminWorldRecordName = (typeof ADMIN_WORLD_RECORDS)[number];

/** ふだんの読み込み (loadAdminWorld) に入れない world.* レコード名。使う道だけが読む (bookmarks = 節目。dev 専用。D-BOOKMARK-001)。 */
export const ADMIN_ON_DEMAND_RECORDS = ['bookmarks'] as const;
export type AdminOnDemandRecordName = (typeof ADMIN_ON_DEMAND_RECORDS)[number];

/** 管理者 PDS の config.* レコード名。 */
export const ADMIN_CONFIG_RECORDS = ['flags', 'maintenance', 'bans', 'prompts'] as const;

/** 管理レコードの prefix。env が空でなければ `<root>.dev`、本番は `<root>`。 */
export function adminNsidPrefix(root: string, env: string | undefined): string {
  return env?.trim() ? `${root}.dev` : root;
}

/** 発見ディレクトリの collection (D-ENV-002)。web の ADMIN_COL.directory と毎時の自動更新
 *  (scripts/refresh-directory.ts) が同じ規則を使う。dev = `<root>.dev.directory`、本番 = `<root>.directory`。 */
export function directoryCollection(root: string, env: string | undefined): string {
  return `${adminNsidPrefix(root, env)}.directory`;
}

/** `<prefix>.world.<name>`。 */
export function adminWorldCollection(prefix: string, name: AdminWorldRecordName | AdminOnDemandRecordName): string {
  return `${prefix}.world.${name}`;
}

/** service auth の lexicon method (lxm)。エンドポイントごとに別値。web と edge が同じ値を使う。 */
export const LXM = {
  whoami: `${AQ_NSID_ROOT}.whoami`,
  meState: `${AQ_NSID_ROOT}.me.state`,
  worldMove: `${AQ_NSID_ROOT}.world.move`,
  worldTeleport: `${AQ_NSID_ROOT}.world.teleport`,
  worldItem: `${AQ_NSID_ROOT}.world.item`,
  worldSkill: `${AQ_NSID_ROOT}.world.skill`,
  worldGear: `${AQ_NSID_ROOT}.world.gear`,
  worldSearch: `${AQ_NSID_ROOT}.world.search`,
  storyBattle: `${AQ_NSID_ROOT}.story.battle`,
  innRest: `${AQ_NSID_ROOT}.world.innRest`,
  shrinePray: `${AQ_NSID_ROOT}.world.shrinePray`,
  partySet: `${AQ_NSID_ROOT}.party.set`,
  partyCandidates: `${AQ_NSID_ROOT}.party.candidates`,
  partyReroll: `${AQ_NSID_ROOT}.party.reroll`,
  partyMode: `${AQ_NSID_ROOT}.party.mode`,
  partyGear: `${AQ_NSID_ROOT}.party.gear`,
  worldReset: `${AQ_NSID_ROOT}.world.reset`,
  battleTurn: `${AQ_NSID_ROOT}.battle.turn`,
  battleCurrent: `${AQ_NSID_ROOT}.battle.current`,
  xpClaim: `${AQ_NSID_ROOT}.xp.claim`,
  xpAdminSet: `${AQ_NSID_ROOT}.xp.adminSet`,
  powerAdminGrant: `${AQ_NSID_ROOT}.power.adminGrant`,
  powerSpend: `${AQ_NSID_ROOT}.power.spend`,
  shopCraft: `${AQ_NSID_ROOT}.shop.craft`,
  shopSell: `${AQ_NSID_ROOT}.shop.sell`,
  shopBuy: `${AQ_NSID_ROOT}.shop.buy`,
  shopForge: `${AQ_NSID_ROOT}.shop.forge`,
  shopDiscard: `${AQ_NSID_ROOT}.shop.discard`,
  shopExchange: `${AQ_NSID_ROOT}.shop.exchange`,
  shopSellGear: `${AQ_NSID_ROOT}.shop.sellGear`,
  adminPdsUsage: `${AQ_NSID_ROOT}.admin.pdsUsage`,
  questAccept: `${AQ_NSID_ROOT}.quest.accept`,
  questComplete: `${AQ_NSID_ROOT}.quest.complete`,
  casinoExchange: `${AQ_NSID_ROOT}.casino.exchange`,
  casinoPlay: `${AQ_NSID_ROOT}.casino.play`,
  casinoPrize: `${AQ_NSID_ROOT}.casino.prize`,
  casinoBonus: `${AQ_NSID_ROOT}.casino.bonus`,
  partyRename: `${AQ_NSID_ROOT}.party.rename`,
  marketList: `${AQ_NSID_ROOT}.market.list`,
  marketCancel: `${AQ_NSID_ROOT}.market.cancel`,
  marketMine: `${AQ_NSID_ROOT}.market.mine`,
  marketBuy: `${AQ_NSID_ROOT}.market.buy`,
  marketAdminHide: `${AQ_NSID_ROOT}.market.adminHide`,
  bookmarkList: `${AQ_NSID_ROOT}.bookmark.list`,
  bookmarkApply: `${AQ_NSID_ROOT}.bookmark.apply`,
  bookmarkRestore: `${AQ_NSID_ROOT}.bookmark.restore`,
  bookmarkStatus: `${AQ_NSID_ROOT}.bookmark.status`,
  oauthStart: `${AQ_NSID_ROOT}.oauth.start`,
  oauthStatus: `${AQ_NSID_ROOT}.oauth.status`,
} as const;
