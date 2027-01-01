/**
 * 節目の一覧 (D-BOOKMARK-001) を、管理データの JSON と設定から作る。話の中身はこのファイルに書かない。
 *
 *   pnpm exec tsx scripts/build-bookmarks.mts --data <管理データの JSON の置き場> --config <設定.json> --out <bookmarks.json> --report <report.md>
 *
 * 設定: { "allies": [{ "name", "archetype", "line" }], "stops": [Stop] }。並びは物語の順。Lv と装備の段は町の帯のおすすめ (TIER_RECOMMEND)。
 * 全部の節目を core の判定で確かめ、1 つでも通らなければ書き出さずに終わる。
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  ARCHETYPES, BOND_TUNING, bookmarkProgress, bookmarkWorldIssue, ITEMS, jobLevelFromXp, loadAdminWorld, NOVICE_ID, npcTown, pendingScenario, questBondPoints, regionOf, tierForRegion, tierRecommend, validateBookmarks,
  type BookmarkAlly, type BookmarkDef,
} from '../packages/core/src/index.js';
import { besidePlace, canWalkToTown, settle, startWalk, targetNpc, targetOpen, Walker, type Place, type Target } from './bookmark-walk.mjs';

interface Stop {
  id: string; name: string; description: string; target: Target;
  adventurerRank: number; battleWins: number; power: number; items: Record<string, number>;
  /** 連れていく人数 (設定の allies の先頭から)。 */
  allies: number;
  /** 省略したら bondEstimate で見積もる。 */
  bond?: number;
  /** 省略したら町の帯から。 */
  tier?: number;
  /** 省略したら相手の隣・相手のいる町。 */
  position?: Place; lastTown?: { x: number; y: number };
}

const { values: args } = parseArgs({ options: { data: { type: 'string' }, config: { type: 'string' }, out: { type: 'string' }, report: { type: 'string' } } });
if (!args.data || !args.config || !args.out || !args.report) throw new Error('--data --config --out --report が要る');
const readJson = (path: string): any => JSON.parse(readFileSync(path, 'utf8'));
const loadErrors: string[] = [];
await loadAdminWorld(async (name) => {
  const path = join(args.data!, `${name}.json`);
  if (!existsSync(path)) return null;
  const json = readJson(path);
  return json.value ?? json;
}, (name, e) => loadErrors.push(`${name}: ${String(e)}`));
if (loadErrors.length) throw new Error(`管理データを読めない\n${loadErrors.join('\n')}`);

const config = readJson(args.config) as { allies: BookmarkAlly[]; stops: Stop[] };
const rows: string[] = [];
const problems: string[] = [];
const bookmarks: BookmarkDef[] = [];
let tier = 1;
/** 仲間ごとの、加わったとき (その人がはじめて入った節目) の勝った回数と済んだ依頼。 */
const joined: Array<{ battleWins: number; questsDone: string[] }> = [];
/** きずなの見積もり。加わってから勝った回数 × 1 + 済んだ依頼の点 (1 人ずつ上限で止める) を、連れている人数で平均する。 */
function bondEstimate(allies: number, battleWins: number, questsDone: string[]): number {
  while (joined.length < allies) joined.push({ battleWins, questsDone });
  const each = joined.slice(0, allies).map((j) => Math.min(BOND_TUNING.max,
    (battleWins - j.battleWins) * BOND_TUNING.battle + questsDone.filter((id) => !j.questsDone.includes(id)).reduce((sum, id) => sum + questBondPoints(id), 0)));
  return each.length ? Math.floor(each.reduce((a, n) => a + n, 0) / each.length) : 0;
}
for (const stop of config.stops) {
  const fail = (why: string) => { problems.push(`${stop.id}: ${why}`); };
  const reached = new Walker().reach(startWalk(), stop.target);
  if (!reached) { fail('条件をたどれない'); continue; }
  const npc = targetNpc(stop.target, reached);
  const town = npc ? npcTown(npc) : null;
  const position = stop.position ?? (npc ? besidePlace(npc) : null);
  const lastTown = stop.lastTown ?? town;
  if (!npc || !position || !lastTown) { fail('相手・立つ場所・町が決まらない'); continue; }
  tier = Math.max(tier, stop.tier ?? (town ? tierForRegion(regionOf(town.x, town.y)) : 1)); // 前の節目より弱くしない
  const { level, grade } = tierRecommend(tier);
  // 持ち物と Lv をそろえてから、条件を満たすイベントを済みにする (適用した後に古いお知らせを出さない)。
  const items = { ...reached.items };
  for (const [id, n] of Object.entries(stop.items)) items[id] = Math.max(items[id] ?? 0, n);
  const walk = settle({ ...reached, items }, Object.fromEntries(ARCHETYPES.map((j) => [j, level])));
  const pick = (key: boolean) => Object.fromEntries(Object.entries(items).filter(([id]) => (ITEMS[id]?.key === true) === key));
  const estimated = bondEstimate(stop.allies, stop.battleWins, walk.questsDone);
  const b: BookmarkDef = {
    id: stop.id, name: stop.name, description: stop.description, level, gearGrade: grade, allies: config.allies.slice(0, stop.allies),
    flags: walk.flags, questsDone: walk.questsDone, activeQuests: [], keyItems: pick(true), openedSpots: walk.openedSpots,
    position: { ...position }, lastTown: { x: lastTown.x, y: lastTown.y }, adventurerRank: stop.adventurerRank, bond: stop.bond ?? estimated, battleWins: stop.battleWins, power: stop.power, items: pick(false),
  };
  bookmarks.push(b);

  // ここからは、できた節目だけを見て確かめる。
  let notices = 0;
  try {
    validateBookmarks([b]);
    const issue = bookmarkWorldIssue(b);
    if (issue) fail(issue);
    for (const hero of [...ARCHETYPES, NOVICE_ID] as const) {
      const p = bookmarkProgress(b, hero);
      const jobXpLevels = Object.fromEntries(Object.entries(p.jobXp).map(([j, xp]) => [j, jobLevelFromXp(xp, j)]));
      notices = Math.max(notices, pendingScenario({ flags: p.flags, questsDone: p.questsDone, jobXpLevels, materials: p.materials }).fired.length);
    }
  } catch (e) { fail(String(e)); }
  const made = { flags: b.flags, questsDone: b.questsDone, items: { ...b.items, ...b.keyItems }, openedSpots: b.openedSpots, log: [] };
  const open = targetOpen(made, stop.target);
  const beside = position.mapId === (npc.mapId ?? 'world') && Math.abs(position.x - npc.x) + Math.abs(position.y - npc.y) === 1;
  const exit = canWalkToTown(made, position);
  if (notices) fail(`適用した直後に古いお知らせが ${notices} 件出る`);
  if (!open) fail('次の依頼・戦闘を始められない');
  if (!beside) fail('相手の隣にいない');
  if (!exit) fail('歩いて町へ出られない');
  const ok = (v: boolean) => (v ? '○' : '×');
  rows.push(`| ${stop.name} | ${'quest' in stop.target ? `依頼 ${stop.target.quest}` : `戦闘 ${stop.target.battle}`} | ${level} | ${grade} | ${b.adventurerRank} | ${b.allies.length} | ${b.bond} | ${b.flags.length} | ${b.questsDone.length} | ${position.mapId} (${position.x},${position.y}) | ${ok(open)} | ${ok(beside)} | ${notices} | ${ok(exit)} |`);
}
validateBookmarks(bookmarks);
writeFileSync(args.report, [
  '# 節目の一覧の確認', '',
  '| 節目 | 次に始めるもの | Lv | 装備の段 | ランク | 仲間 | きずな | フラグ | 済んだ依頼 | 場所 | 始められる | 相手の隣 | 古いお知らせ | 歩いて町へ出られる |',
  '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|', ...rows, '',
  '古いお知らせは、16 職と見習いの全部で数えたうちの最大。', '',
  `きずなの計算: 仲間ごとに「加わってから勝った回数 × ${BOND_TUNING.battle} + その間に済んだ依頼 (本編 ${BOND_TUNING.mainQuest}・ほか ${BOND_TUNING.sideQuest})」を足し (1 人の上限 ${BOND_TUNING.max})、連れている人数で平均して切り捨てる。加わった時期は、その人がはじめて入った節目とする。負け・にげる・回復で上がるぶんは数えない。設定に bond があればその値を使う (${config.stops.filter((s) => s.bond !== undefined).map((s) => `${s.name}: ${s.bond}`).join('、') || 'なし'})。`, '', problems.length ? `## 通らなかったもの\n\n${problems.map((p) => `- ${p}`).join('\n')}` : '全部通った。', '',
].join('\n'));
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
writeFileSync(args.out, `${JSON.stringify({ bookmarks }, null, 2)}\n`);
console.log(`${bookmarks.length} 件を書いた`);
