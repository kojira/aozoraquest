/**
 * **tier2 の入口の道を 越えられるか** の sim (D-T2ENTRY-001)。あぜみち → どんぐり の道を、本物の歩き方で何度も歩く。
 *
 * sim-early-journey の道の数字は「1 戦の負け率」で、道を越えられるかは測っていなかった (1 戦 81% でも 25 戦つづけて勝つのは 0.5%)。
 * ここでは 1 回の「越える」までの 全滅の数と パワーを数える:
 * - 道: 街から街への最短の道を地方ごとに区切り、地形の遭遇率の合計 (期待値) をポアソンで引く (sim-early-journey と同じ)。
 *   ROUTE=towns なら むぎばたけ・きつつき を通る (街のマスで全快・負けたら最後に入った街へ戻る = edge の lastTown)。
 * - 1 戦: edge の sealEncounter と同じ (地方の相性・帯・群れは戦闘に出る人数で)。主人公は sim-party と同じ手 (全体技 → 弱い敵)、
 *   仲間は core の allyAutoAction。倒れた仲間がいれば 起こすどうぐ、HP の低い人には 回復のどうぐ。
 * - FLEE=all は 道の敵から いつも にげる (通しプレイの「全部にげる」)。
 * - にげる (FLEE=1): 群れ (2 体以上)・回復役・はめつのうた の敵からは はじめのターンから にげる (本物の式・回り込まれると敵だけ動く)。
 *   逃げきれたら 0P。FLEE=0 は全部たたかう。FLEEHEAL=0 なら 1 体の回復役とは たたかう。
 * - 戦いのあいだ: HP・MP・倒れた仲間は持ちこす。回復役の仲間は とくぎで回復、のこりは やくそう (1 個 10) で HEALTO (既定 8 割) まで。
 *   回復役の MP が 3 割を切ったら そらのしずく。
 * - 全滅: 出た街へ戻る (全員 全快・倒れた仲間も起きる)。やくそう・しずくを買いなおして はじめから (MAXTRY 回まで)。
 *   ROADREST: 道の前半で やくそうが尽き HP 半分を切ったら引きかえす。CAREFUL=1: 道の前半で仲間が倒れたら引きかえす。
 *   引きかえしても 倒れた仲間は ほこら (SHRINES=あぜみちの里,…) の街でしか起きない (うしろの ほこらへ戻る。先の ほこらの街に着いたら そこで起こす)。
 * - パワー: 1 戦 1P (勝っても負けても)・にげきれば 0・やくそう 2P・しずく 3P・ひだまりのしずく 9P・ほこら (shrinePriceAt)。
 *
 * パーティ (CFG):
 *   nat  = ふつうに着く 3 人 (主人公 Lv HERO、仲間は あぜみちのギルドの候補の Lv = recruitTierLevel(tier, 帯) + 0〜2 + ★、前衛と回復役をえらぶ)。
 *          装備は あぜみちの店の 2 段目 (主人公の職の 1 式と、店の品から仲間が着られる物)。
 *   t1   = 同じ 3 人で 1 段目の装備 (壁の手前で 2 段目を買わない)。
 *   play = 通しプレイ (D-DEVPLAY-001) の後半: 戦士 Lv20・守護者 Lv9・魔法使い Lv4、2 段目 4 部位。sim の検算用。
 *   real = nat と同じ 3 人で、装備は **手持ちの魔石で買えるものだけ** (D-T2HUB-001)。雇った仲間は はだか (+ ぬののふく)。
 *          主人公も 1 段目から。あぜみちを出るときの魔石は STONES0 (既定は sim-early-journey の中央値)。街ごとに その店の値札
 *          (町のテーマの魔石) で 部位ごとに 主人公 → 仲間 の順に買う。勝つと 敵の落とす魔石 (rollDrops) と XP (Lv が上がる)、全滅で魔石を落とす (rollDefeatLoss)。
 *          雇った仲間は ギルドの貸し出し (guildIssuedGear) を着る。HIREGEAR=0 で貸し出しの前 (はだか) を測る。
 * 4 章 (ROUTE=kasumi・HUB=1): どんぐり → かすみ まで歩き、かすみのまわり (地方 43) で 4 章の依頼 (見張りガラス 4・きりミミズク 3・風の魔石 3・
 *   地の魔石 2・井戸の こけスライム) をこなす (仲間が倒れたら街へ戻り ほこら 12P)。そのあと 中ボス きんのとうろう の 1 回目
 *   (力押し = どうぐなし / 弱点 = よわりぐさ 2・みずでっぽう 3、前ぶれで 水を当てるか ぼうぎょ)。BOSS_ONLY=1 は 中ボスだけ (BOSS_ID・BOSS_LV・WEAKITEMS)。FLEE=big は 3 体以上の群れからだけ にげる。FLEE=smart は それに加えて
 *   2 体でも 主人公の HP が 6 割を切っているか 仲間が倒れていれば にげる。FLEE=normal (ふつうに戦う人) は 3 体以上・回復役か はめつのうた の
 *   入った 2 体・弱っているときの 2 体から にげる (1 体と ふつうの 2 体とは たたかう)。
 * 通しプレイに合わせる (D-T2CALIB-001。同じ人・同じ装備で 1 撃・回復は本物と合った。ずれていたのは前提):
 *   CFG=dp2 / dp3 = 通しプレイ D-DEVPLAY-002 の むぎばたけ の 2 人 / 3 人 (戦士 Lv11・巫女 Lv9・魔法使い Lv10 の貸し出し)。
 *   CFG=dpA = 巫女 Lv9 と あぜみちで ただで雇える Lv10〜11 (くじの職・あぜみちの貸し出し)。DPGEAR・DPISSUE で装備を差しかえる。
 *   DPBAG=1 で 勝って XP・魔石、着いた街で買えるものを買う。DROPS=1 で 勝って落ちた やくそう・しずく を使う。
 *   ROUTE=mugi (むぎばたけ→きつつき→どんぐり→かすみ)・mk (むぎばたけ→きつつき)・dk (どんぐり→かすみ)。
 *   WINDOW_TRIES=4 = 置かれた敵 (30 分の枠のうちに 4 回 出なおす。勝ったマスは出ない)。HEROAI=plain = いちばん前を たたかう・4 割で やくそう。
 *   HIDAMARI=0 (ひだまりのしずく を持たない)・REST_HERBS (前半で やくそうが この数以下なら引きかえす)。
 *   SORTIE_P (街を出るときのパワー。0P の戦いは落とし物も XP も無い)・RETREAT=0.55 (前半で主人公が 55% を切ったら引きかえす)・FIELDSKILL=0 (道で回復のとくぎを使わない)。
 *   本物に合わせた例: HERO=11 CFG=dp3 ROUTE=mugi FLEE=smart HERBS=6 SORTIE_P=4 TONICS=0 HIDAMARI=0 WINDOW_TRIES=4 DROPS=1 HEROAI=plain
 *     RETREAT=0.55 FIELDSKILL=0 DPGEAR='{"armor":"ar-iron"}' SHRINES=きつつきの杜,かすみの街
 * 5〜7 章の道 (D-T2MID-001): CFG=dp4 (通しプレイ 004 の かすみの 3 人)・dp3m (003 の いしだたみの 4 人)。NMATES=3 で 4 人。
 *   例: CFG=dp4,nat,t1 ROUTE=ishi HERO=13 FLEE=normal HERBS=20 TONICS=2 HIDAMARI=0 RETREAT=0.5 REST_HERBS=3 SHRINES=かすみの街
 *   (it・tk は NMATES=3、tk は HERO=14)。ENTRY_ONLY=dusk-bat で 全快からその敵 1 体だけの 1 戦。TRACE_GROUP=dusk-bat で その敵の戦いを出す。
 * 使い方:
 *   WORLD_DIR=/tmp/w CFG=nat,t1,play TRIALS=80 ROUTE=towns CAREFUL=1 SHRINES=あぜみちの里,きつつきの杜 pnpm --filter @aozoraquest/core sim:t2-road
 *   HERO=14・MATES=8,5 (仲間の Lv を固定)・HIRE=10 (ギルドの土台を上書き)・HERBS=40・TONICS=6・REGION_ONLY=50 (入口の 1 戦を測る地方)
 *   MONPATCH / SHOPPATCH / T2SCALE (データ・倍率を sim の中だけ書きかえる)・SHOW_GROUPS=1 (群れごとの勝ち・逃げ・全滅)・TRACE=1 (1 回目の道の 1 戦ずつ)
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const core = (await import(`${resolve(here, '..')}/packages/core/src/index.js`)) as any;
const dir = process.env.WORLD_DIR;
if (!dir) throw new Error('WORLD_DIR (admin-data get の出力を置いたディレクトリ) が要る');
/** MONPATCH='{"karami-zuta":{"healAmount":8}}'・SHOPPATCH='{"320,832":{"favoredMonsterId":"moss-slime"}}' で
 *  敵と店のデータを sim の中だけ書きかえる (データを書く前の見積もり)。 */
const MONPATCH: Record<string, any> = JSON.parse(process.env.MONPATCH ?? '{}');
const SHOPPATCH: Record<string, any> = JSON.parse(process.env.SHOPPATCH ?? '{}');
const rec = (n: string) => { try { const j = JSON.parse(readFileSync(`${dir}/${n}.json`, 'utf8')); const v = j.value ?? j.records?.[0]?.value ?? null;
  if (n === 'monsters' && v) for (const m of v.monsters) if (MONPATCH[m.id]) Object.assign(m, MONPATCH[m.id]);
  if (n === 'shops' && v) for (const sh of v.shops) if (SHOPPATCH[`${sh.x},${sh.y}`]) Object.assign(sh, SHOPPATCH[`${sh.x},${sh.y}`]);
  return v; } catch { return null; } };
await core.loadAdminWorld(async (n: string) => rec(n), (n: string, e: unknown) => console.error('ERR', n, String(e).slice(0, 160)));

/** BANDPATCH='{"43":1}' で地方の帯を sim の中だけ書きかえる (REGION_BANDS)。 */
for (const [k, v] of Object.entries(JSON.parse(process.env.BANDPATCH ?? '{}'))) (core.REGION_BANDS as any)[k] = v;
/** GROUPPATCH='{"t2":{"3":[0.15,0.02,0,0]}}' で群れの表 (BATTLE_TUNING.groupChance) を sim の中だけ書きかえる。 */
for (const [k, v] of Object.entries(JSON.parse(process.env.GROUPPATCH ?? '{}'))) Object.assign((core.BATTLE_TUNING.groupChance as any)[k], v);
/** T2SCALE='{"stat":0.8,"hp":3}' で tier2 の道の敵の倍率を sim の中だけ書きかえる。 */
if (process.env.T2SCALE) (core.BATTLE_TUNING.monsterTierScale as any)[2] = JSON.parse(process.env.T2SCALE);
/** TSCALE='{"3":{"stat":1,"hp":4.5}}' で tier3 から先の道の敵の倍率を sim の中だけ書きかえる。 */
for (const [k, v] of Object.entries(JSON.parse(process.env.TSCALE ?? '{}'))) (core.BATTLE_TUNING.monsterTierScale as any)[k] = v;
const { startBattle, resolveTurnMulti, autoBattleAction, skillMpCostOf, partyMembers, SKILLS, BATTLE_TUNING } = core;
const TRIALS = Number(process.env.TRIALS ?? 200), HERBS = Number(process.env.HERBS ?? 40), TONICS = Number(process.env.TONICS ?? 6), FLEE = process.env.FLEE !== '0', FLEE_BIG = process.env.FLEE === 'big' || process.env.FLEE === 'smart', FLEE_SMART = process.env.FLEE === 'smart', FLEE_NORMAL = process.env.FLEE === 'normal';
const HEALTO = Number(process.env.HEALTO ?? 0.8), SHRINES = new Set((process.env.SHRINES ?? '').split(',').filter(Boolean)), ROADREST = process.env.ROADREST !== '0', MAXTRY = Number(process.env.MAXTRY ?? 20);
const CFGS = (process.env.CFG ?? 'nat,t1').split(',');
const HERO = Number(process.env.HERO ?? 14);
/** 街を出るときの ひだまりのしずく (既定 2)。HEROAI=plain は 通しプレイの操作 (いちばん前の敵を たたかう・4 割を切った人に やくそう)。 */
const HIDAMARI = Number(process.env.HIDAMARI ?? 2), HERO_PLAIN = process.env.HEROAI === 'plain';
/** 置かれた敵の 30 分枠のうちに出なおす回数 (WINDOW_TRIES。既定 0 = 出なおすたびに ちがう敵。通しプレイは 4 回の全滅が同じ枠だった)。 */
const WINDOW_TRIES = Number(process.env.WINDOW_TRIES ?? 0);
/** 道の前半で 引きかえす やくそうの数 (REST_HERBS。既定 0 = 尽きたら)。ふつうの人は 少なくなったら街で休む。 */
const REST_HERBS = Number(process.env.REST_HERBS ?? 0);
/** DROPS=1: 勝って落ちた やくそう・そらのしずく を道で使う (既定 0 = 前のまま)。 */
const DROPS = process.env.DROPS === '1';
/** SORTIE_P: 街を出るときのパワー (やくそうを買ったあと)。1 戦 1P、0P の戦いは 落とし物も XP も無い (edge の rewarded)。未指定は 足りる。 */
const SORTIE_P = process.env.SORTIE_P === undefined ? Infinity : Number(process.env.SORTIE_P);
/** NMATES=3: 仲間 3 人 (冒険者ランク 4 = いしだたみ の終わりから 4 人で歩く)。 */
const MATES = (process.env.MATES ?? (process.env.NMATES === '3' || ['os', 'ois', 'sf', 'oy'].includes(process.env.ROUTE ?? '') ? '0,0,0' : '0,0')).split(',').map(Number);

// ─── 道 ───
const S = core.WORLD_SIZE as number, overlay = core.worldOverlay();
const townBy = (name: string) => overlay.towns.find((t: any) => t.name === name);
/** 5 章の道 (D-T2MID-001): ROUTE=ishi (かすみ → いしだたみ)・kemono (かすみ → いしだたみ → いただき → けものみち)・ik (いしだたみ → いただき → けものみち)・it (いしだたみ → いただき)・tk (いただき → たかね → けものみち。たかね で休む)。
 *  この道は 出る街 (かすみ・いしだたみ) で雇い・買う (nat・t1・real の仲間と店)。ほかの道は あぜみち。 */
const MID_ROUTES: Record<string, string[]> = { ishi: ['かすみの街', 'いしだたみの宿場'], kemono: ['かすみの街', 'いしだたみの宿場', 'いただきの関', 'けものみちの砦'], ik: ['いしだたみの宿場', 'いただきの関', 'けものみちの砦'], it: ['いしだたみの宿場', 'いただきの関'], tk: ['いただきの関', 'たかねの砦', 'けものみちの砦'] };
/** 8〜10 章の道 (D-T3ALLY-001): os (おにび → さかみち)・sf (さかみち → 舟 → おおわし)・oy (おおわし → 舟 → さかみちの岸 → やまねこ)。
 *  出る街 (おにび・さかみち・おおわし) で雇い・買う (lp・lt1 の仲間と店)。MAXTIER=4 なら tier5 以上の地方を通らない道 (地図を見て よける人)。 */
const LATE_ROUTES: Record<string, string[]> = { os: ['おにびの関', 'さかみちの宿'], ois: ['おにびの関', 'いしだたみの宿場', 'さかみちの宿'], sf: ['さかみちの宿', 'おおわしの砦'], oy: ['おおわしの砦', 'やまねこの砦'] };
const MID_ROUTE = MID_ROUTES[process.env.ROUTE ?? ''] ?? LATE_ROUTES[process.env.ROUTE ?? ''];
const FROM = townBy(MID_ROUTE ? MID_ROUTE[0]! : 'あぜみちの里');
const MAXTIER = Number(process.env.MAXTIER ?? 99);
type Pt = { x: number; y: number };
/** 渡し舟 (interiors の gate。ch9_done から): さかみちの岸 (599,807) → おおわしの岸 (748,924)、帰りは (748,925) → (600,807)。
 *  舟の道は 歩く区間 (乗り場まで・降り場から) だけを数える。やまねこの入口は つりばし (664,828)。 */
const FERRY_LEGS: Record<string, Array<[Pt, Pt]>> = {
  'さかみちの宿→おおわしの砦': [[{ x: 599, y: 809 }, { x: 599, y: 807 }], [{ x: 748, y: 924 }, { x: 749, y: 923 }]],
  'おおわしの砦→やまねこの砦': [[{ x: 600, y: 807 }, { x: 664, y: 828 }]],
};
function walkOf(a: Pt, b: Pt) {
  const prev = new Int32Array(S * S).fill(-2); const q = new Int32Array(S * S); let h = 0, t = 0;
  prev[a.y * S + a.x] = -1; q[t++] = a.y * S + a.x;
  while (h < t) { const p = q[h++]!, px = p % S, py = (p - px) / S;
    for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) { const x = (px + dx + S) % S, y = (py + dy + S) % S, k = y * S + x; if (prev[k] !== -2 || !core.isWalkableAt(x, y)) continue;
      if (core.tierForRegion(core.regionOf(x, y)) > MAXTIER && !(x === b.x && y === b.y)) continue; prev[k] = p; q[t++] = k; } }
  if (prev[b.y * S + b.x] === -2) throw new Error(`道が無い (${a.x},${a.y}) → (${b.x},${b.y}) MAXTIER=${MAXTIER}`);
  const path: number[] = []; for (let k = b.y * S + b.x; k !== -1; k = prev[k]!) path.push(k); path.reverse();
  return path;
}
function legOf(a: any, b: any) {
  const path = (FERRY_LEGS[`${a.name}→${b.name}`] ?? [[a, b]]).flatMap(([p, q]) => walkOf(p, q));
  const segs: Array<{ region: number; tier: number; enc: number }> = [];
  for (const p of path) { const x = p % S, y = (p - x) / S; const region = core.regionOf(x, y); const rate = core.encounterRateFor(core.terrainAt(x, y));
    const last = segs[segs.length - 1]; if (last && last.region === region) last.enc += rate; else segs.push({ region, tier: core.tierForRegion(region), enc: rate }); }
  // ENCSCALE=0.5: 遭遇の期待値を sim の中だけ何倍かにする (道の長さ・遭遇率を変えたときの見積もり)。
  // REGION_ENCSCALE='{"52":0}': 地方ごとの倍率 (どの地方の遭遇が効いているかを分ける)。
  const byRegion: Record<string, number> = JSON.parse(process.env.REGION_ENCSCALE ?? '{}');
  for (const g of segs) g.enc *= Number(process.env.ENCSCALE ?? 1) * (byRegion[g.region] ?? 1);
  return { steps: path.length - 1, segs };
}
/** ROUTE=towns: むぎばたけ・きつつき を通る (街のマスで全快し、負けたら最後に入った街へ戻る = edge の lastTown)。既定は まっすぐ。 */
const ROUTE = (MID_ROUTE ?? (process.env.ROUTE === 'dk' ? ['どんぐりの杜', 'かすみの街'] : process.env.ROUTE === 'mk' ? ['むぎばたけの里', 'きつつきの杜'] : process.env.ROUTE === 'mugi' ? ['むぎばたけの里', 'きつつきの杜', 'どんぐりの杜', 'かすみの街'] : process.env.ROUTE === 'kasumi' ? ['あぜみちの里', 'むぎばたけの里', 'きつつきの杜', 'どんぐりの杜', 'かすみの街'] : process.env.ROUTE === 'towns' ? ['あぜみちの里', 'むぎばたけの里', 'きつつきの杜', 'どんぐりの杜'] : ['あぜみちの里', 'どんぐりの杜'])).map(townBy);
const LEGS = ROUTE.slice(0, -1).map((t, i) => legOf(t, ROUTE[i + 1]));
const LEG = { steps: LEGS.reduce((a, l) => a + l.steps, 0), segs: LEGS.flatMap((l) => l.segs) };

// ─── パーティ ───
/** 手持ち (real だけ): 魔石・XP (主人公と仲間)。 */
interface Bag { stones: Record<string, number>; xp: number; mateXp: Record<string, number>; bought?: Record<string, number>; arrive?: Record<string, number> }
interface Party { label: string; job: string; lv: number; gear: any; mates: Array<{ id: string; archetype: string; level: number; gear: any }>; flee: boolean; bag?: Bag }
const eq = (id: string) => core.EQUIPMENT.find((e: any) => e.id === id);
const score = (e: any) => (e.bonus.def ?? 0) * 3 + (e.bonus.maxHp ?? 0) + (e.bonus.atk ?? 0) * 2 + (e.bonus.int ?? 0) * 2 + (e.bonus.agi ?? 0) * 0.5;
function gearFrom(job: string, ids: readonly string[]): any {
  const ok = ids.map(eq).filter((e: any) => e && !e.casinoOnly && !e.fixedDamage && (e.hands ?? 1) === 1 && core.canEquip(job, e));
  const out: any = {};
  for (const slot of ['weapon', 'shield', 'head', 'armor', 'feet', 'charm']) { const e = ok.filter((x: any) => x.slot === slot).sort((a: any, b: any) => score(b) - score(a))[0]; if (e) out[slot] = { id: e.id, level: 0 }; }
  return out;
}
/** 1 段目の店の品 (ふたば〜こだま で買える、属性なし・職の専用品なし)。 */
const G1 = core.EQUIPMENT.filter((e: any) => e.grade === 1 && e.price?.power > 0 && !e.element && !e.jobOnly).map((e: any) => e.id);
function partyOf(cfg: string, r: () => number): Party {
  const pick = () => core.ARCHETYPES[Math.floor(r() * core.ARCHETYPES.length)] as string;
  if (cfg === 'play3') {
    // 通しプレイ part3 (D-DEVPLAY-001、D-T2HUB-001 の検算): 戦士 Lv21・守護者 Lv10・詩人 Lv12。装備は issues.md I-28 のとおり。
    const g = { weapon: { id: 'wp-warrior-mid', level: 4 }, armor: { id: 'ar-iron', level: 3 }, shield: { id: 'wp-iron-shield', level: 3 }, charm: { id: 'ch-def-g2', level: 4 } };
    return { label: cfg, job: 'warrior', lv: 21, gear: g, flee: FLEE, mates: [
      { id: 'm0', archetype: 'guardian', level: 10, gear: { weapon: { id: 'wp-sword-g2', level: 3 }, armor: { id: 'ar-iron', level: 3 }, shield: { id: 'sh-wood', level: 5 }, head: { id: 'hd-leather-hat', level: 1 }, feet: { id: 'ft-cloth-shoes', level: 2 } } },
      { id: 'm1', archetype: 'poet', level: 12, gear: { weapon: { id: 'wp-knife', level: 3 }, armor: { id: 'ar-scholar', level: 2 }, charm: { id: 'ch-traveler', level: 3 } } }] };
  }
  if (cfg === 'dp2' || cfg === 'dp3' || cfg === 'dpA') {
    // 通しプレイ D-DEVPLAY-002 の むぎばたけ (検算、D-T2CALIB-001): 戦士 Lv11 (てつのつるぎ・1 段目の防具)・モモ 巫女 Lv9 (自分の 1 段目)・
    // dp3 は ホタル 魔法使い Lv10 (むぎばたけのギルドの貸し出し = guildIssuedGear)。HERO・MATES で Lv を上書き。
    // DPGEAR='{"armor":"ar-iron"}' で主人公の部位を差しかえる (強化 0)。DPISSUE=2 で ホタルの貸し出しの段を上書き。
    const g: any = { weapon: { id: 'wp-sword-g2', level: 0 }, armor: { id: 'ar-leather', level: 0 }, shield: { id: 'sh-wood', level: 1 }, head: { id: 'hd-leather-hat', level: 1 }, feet: { id: 'ft-cloth-shoes', level: 4 }, charm: { id: 'ch-traveler', level: 2 } };
    for (const [slot, id] of Object.entries(JSON.parse(process.env.DPGEAR ?? '{}'))) g[slot] = { id, level: 0 };
    const lv = (i: number, d: number) => (process.env.MATES ? MATES[i] ?? d : d);
    const mates = [{ id: 'm0', archetype: 'miko', level: lv(0, 9), gear: { weapon: { id: 'wp-knife', level: 1 }, armor: { id: 'ar-cloth', level: 0 }, head: { id: 'hd-leather-hat', level: 3 }, feet: { id: 'ft-cloth-shoes', level: 2 }, charm: { id: 'ch-traveler', level: 2 } } }];
    if (cfg === 'dp3') mates.push({ id: 'm1', archetype: 'mage', level: lv(1, 10), gear: core.guildIssuedGear('mage', process.env.DPISSUE ? Number(process.env.DPISSUE) : core.guildIssueGrade(townBy('むぎばたけの里'))) });
    // dpA: 2 人目を あぜみちのギルドで ただで雇える人 (主人公 Lv 以下の Lv10〜11・くじの職・あぜみちの貸し出し) にする。ふつうの人の 3 人。
    if (cfg === 'dpA') { const a = pick(); mates.push({ id: 'm1', archetype: a, level: lv(1, 10 + Math.floor(r() * 2)), gear: core.guildIssuedGear(a, process.env.DPISSUE ? Number(process.env.DPISSUE) : core.guildIssueGrade(FROM)) }); }
    // DPBAG=1: 勝って XP (Lv が上がる) と魔石。街の店で買えるものを買う (shopReal)。魔石は通しプレイの むぎばたけ の手持ち。
    const bag: Bag | undefined = process.env.DPBAG === '1' ? { stones: { 'stone-earth': 12, 'stone-water': 17, 'stone-fire': 7, 'stone-wind': 3 }, xp: core.xpForAllyLevel('warrior', HERO), mateXp: Object.fromEntries(mates.map((m) => [m.id, core.xpForAllyLevel(m.archetype, m.level)])) } : undefined;
    const dp: Party = { label: cfg, job: 'warrior', lv: HERO, gear: g, flee: FLEE, mates, ...(bag ? { bag } : {}) };
    if (bag) shopReal(dp, ROUTE[0]);
    return dp;
  }
  if (cfg === 'dp4') {
    // 通しプレイ D-DEVPLAY-004 の かすみ (4 章の終わり、D-T2MID-001 の検算): 戦士 Lv13 (戦士の剣+4・鉄のよろい・鉄の盾・こがねのブーツ・
    // 1 段目の かぶと・おまもり = atk +21・def +25)・オボロ 戦士 Lv12 (こだまの貸し出し = 1 段目)・アラタ 賢者 Lv11 (あぜみちの貸し出し = 2 段目)。
    // DP4ARMOR=1 は オボロに 鉄のよろい (3 回目の全滅のあと かすみで買った)。HERO・MATES で Lv を上書き。
    const g: any = { weapon: { id: 'wp-warrior-mid', level: 4 }, armor: { id: 'ar-iron', level: 0 }, shield: { id: 'wp-iron-shield', level: 0 }, feet: { id: 'pc-g2-kogane-boots', level: 0 }, head: { id: 'hd-leather-hat', level: 0 }, charm: { id: 'ch-traveler', level: 0 } };
    const lv = (i: number, d: number) => (process.env.MATES ? MATES[i] ?? d : d);
    const oboro = core.guildIssuedGear('warrior', 1); if (process.env.DP4ARMOR === '1') oboro.armor = { id: 'ar-iron', level: 0 };
    return { label: cfg, job: 'warrior', lv: HERO, gear: g, flee: FLEE, mates: [
      { id: 'm0', archetype: 'warrior', level: lv(0, 12), gear: oboro },
      { id: 'm1', archetype: 'sage', level: lv(1, 11), gear: core.guildIssuedGear('sage', 2) }] };
  }
  if (cfg === 'dp3m') {
    // 通しプレイ D-DEVPLAY-003 の いしだたみ (5 章の終わり、検算): 戦士 Lv13 (dp4 と同じ 主人公の装備)・ゲンタ 詩人・カナタ 守護者・
    // ユキノ 賢者 (いしだたみで雇った) の 4 人、仲間は Lv12 で ギルドの貸し出し 2 段目 (カナタは てつのぼう・鉄のよろい)。
    const g: any = { weapon: { id: 'wp-warrior-mid', level: 4 }, armor: { id: 'ar-iron', level: 0 }, shield: { id: 'wp-iron-shield', level: 0 }, feet: { id: 'pc-g2-kogane-boots', level: 0 }, head: { id: 'hd-leather-hat', level: 0 }, charm: { id: 'ch-traveler', level: 0 } };
    const lv = (i: number, d: number) => (process.env.MATES ? MATES[i] ?? d : d);
    return { label: cfg, job: 'warrior', lv: HERO, gear: g, flee: FLEE, mates: [
      { id: 'm0', archetype: 'poet', level: lv(0, 12), gear: core.guildIssuedGear('poet', 2) },
      { id: 'm1', archetype: 'guardian', level: lv(1, 12), gear: { weapon: { id: 'wp-club-g2', level: 0 }, armor: { id: 'ar-iron', level: 0 } } },
      { id: 'm2', archetype: 'sage', level: lv(2, 12), gear: core.guildIssuedGear('sage', 2) }] };
  }
  if (cfg === 'dp4o') {
    // 通しプレイ D-DEVPLAY-004 の おにび (8 章の終わり、D-T3ALLY-001 の検算): 戦士 Lv18 (まもりの剛剣・はがねのよろい・たて・かぶと・こがねのブーツ・
    // はがねのおまもり)・オボロ 戦士 Lv15 (主人公の 2 段目のおさがり)・アラタ 賢者 Lv13 (2 段目の貸し出し + 天啓の錫杖)・ミズキ 詩人 Lv16 (おにびで雇った = はだか)。
    // DP4ARMOR=1 は 1 回目の全滅のあと買った 3 段目の胴 (オボロ はがねのよろい・アラタ と ミズキ はがねのマント)。HERO・MATES で Lv を上書き。
    const g: any = { weapon: { id: 'wp-warrior-high', level: 0 }, armor: { id: 'ar-heavy-g3', level: 0 }, shield: { id: 'sh-g3', level: 0 }, head: { id: 'hd-heavy-g3', level: 0 }, feet: { id: 'pc-g2-kogane-boots', level: 0 }, charm: { id: 'ch-def-g3', level: 0 } };
    const lv = (i: number, d: number) => (process.env.MATES ? MATES[i] ?? d : d);
    const oboro: any = { weapon: { id: 'wp-warrior-mid', level: 4 }, armor: { id: 'ar-iron', level: 0 }, shield: { id: 'wp-iron-shield', level: 0 }, head: { id: 'hd-leather-hat', level: 0 }, charm: { id: 'ch-traveler', level: 0 } };
    const arata: any = { ...core.guildIssuedGear('sage', 2), weapon: { id: 'wp-sage-high', level: 0 } };
    const mizuki: any = {};
    if (process.env.DP4ARMOR === '1') { oboro.armor = { id: 'ar-heavy-g3', level: 0 }; arata.armor = { id: 'ar-cloth-g3', level: 0 }; mizuki.armor = { id: 'ar-cloth-g3', level: 0 }; }
    return { label: cfg, job: 'warrior', lv: HERO, gear: g, flee: FLEE, mates: [
      { id: 'm0', archetype: 'warrior', level: lv(0, 15), gear: oboro },
      { id: 'm1', archetype: 'sage', level: lv(1, 13), gear: arata },
      { id: 'm2', archetype: 'poet', level: lv(2, 16), gear: mizuki }] };
  }
  if (cfg === 'lp' || cfg === 'lt1') {
    // 8〜10 章の ふつうの人 (D-T3ALLY-001): 主人公は くじの職・HERO の Lv・出る街の段の 1 式 (lp) か 1 つ前の段の 1 式 (lt1)。
    // 仲間 3 人は 出る街のギルドで雇う (recruitTierLevel + 0〜2 + ★、前衛・回復役・くじ)。貸し出しは guildIssueGrade (ISSUE=n で段を上書き)。
    // ALLYSTONES=n: 主人公の 1 式のあとに のこった 町の魔石 n 個で、仲間の品を 胴 → 武器 → … の順に買う (shopReal)。
    const job = pick(); const grade = core.townShopGrade(FROM) - (cfg === 'lt1' ? 1 : 0);
    const gear: any = {}; for (const id of core.jobGradeSet(job, grade)) gear[eq(id).slot] = { id, level: 0 };
    const base = process.env.HIRE ? Number(process.env.HIRE) : core.recruitTierLevel(core.tierForRegion(FROM.region), core.bandForRegion(FROM.region));
    const hire = () => base + Math.floor(r() * 3) + (() => { const x = r(); return x < 0.7 ? 0 : x < 0.95 ? 1 : 2; })();
    const role = core.RECRUIT_ROLE as Record<string, string>;
    const choose = (want?: string) => { const three = [pick(), pick(), pick()]; return want ? three.find((a) => role[a] === want) ?? three[0]! : three[0]!; };
    const issue = process.env.ISSUE !== undefined ? Number(process.env.ISSUE) : core.guildIssueGrade(FROM);
    const mates = MATES.map((lv, i) => { const a = choose(i === 0 ? 'front' : i === 1 ? 'healer' : undefined); return { id: `m${i}`, archetype: a, level: process.env.MATES ? lv : hire(), gear: core.guildIssuedGear(a, issue) }; });
    const p: Party = { label: cfg, job, lv: HERO, gear, mates, flee: FLEE };
    const allyStones = Number(process.env.ALLYSTONES ?? 0);
    if (allyStones > 0) { const theme = core.townShopStock(FROM, overlay.towns.indexOf(FROM)).materialId; p.bag = { stones: { [theme]: allyStones }, xp: 0, mateXp: {} }; shopReal(p, FROM, true); delete p.bag; }
    return p;
  }
  if (cfg === 'play') {
    const g = { weapon: { id: 'wp-warrior-mid', level: 4 }, armor: { id: 'ar-iron', level: 3 }, shield: { id: 'wp-iron-shield', level: 3 }, charm: { id: 'ch-def-g2', level: 4 } };
    return { label: cfg, job: 'warrior', lv: 20, gear: g, flee: true, mates: [
      { id: 'm0', archetype: 'guardian', level: 9, gear: { armor: { id: 'ar-iron', level: 3 } } },
      { id: 'm1', archetype: 'mage', level: 4, gear: { armor: { id: 'ar-scholar', level: 2 }, weapon: { id: 'wp-staff-g2', level: 1 } } }] };
  }
  const job = pick();
  const stock = core.townShopStock(FROM, overlay.towns.indexOf(FROM), job).equipment as string[];
  const ids = cfg === 't1' ? G1 : [...G1, ...stock];
  // ギルドの貸し出し (D-T2HUB-001): あぜみちのギルドで雇った人は その段の 武器と胴 を借りて来る (core の guildIssuedGear)。HIREGEAR=0 で前のまま (はだか)。
  const hireGear = (a: string) => (process.env.HIREGEAR === '0' ? {} : core.guildIssuedGear(a, core.guildIssueGrade(FROM)));
  // 仲間の Lv は あぜみちのギルドの候補と同じ引き方 (recruitTierLevel(tier, 帯) + 0〜2 + ★の上乗せ)。MATES=8,5 なら その Lv に固定。HIRE=n で土台だけ上書き。
  const base = process.env.HIRE ? Number(process.env.HIRE) : core.recruitTierLevel(core.tierForRegion(FROM.region), core.bandForRegion(FROM.region));
  const hire = () => base + Math.floor(r() * 3) + (() => { const x = r(); return x < 0.7 ? 0 : x < 0.95 ? 1 : 2; })();
  // 用意した人は ギルドの 3 人から役割で選ぶ (1 人目は前衛、2 人目は回復役。いなければ 1 人目の候補)。PICK=0 は くじ のまま。
  const role = core.RECRUIT_ROLE as Record<string, string>;
  const choose = (want: string) => { const three = [pick(), pick(), pick()]; return process.env.PICK === '0' ? three[0]! : three.find((a) => role[a] === want) ?? three[0]!; };
  const mates = MATES.map((lv, i) => { const level = process.env.MATES ? lv : hire(); const a = choose(i === 0 ? 'front' : 'healer');
    // real・t1 は 雇ったままの仲間 (ギルドの貸し出しだけ)。t1 (壁の手前の人) も同じ仲間を雇う。
    return { id: `m${i}`, archetype: a, level, gear: cfg === 'real' || cfg === 't1' ? hireGear(a) : gearFrom(a, ids) }; });
  if (cfg !== 'real') return { label: cfg, job, lv: HERO, gear: gearFrom(job, ids), mates, flee: FLEE };
  // real: 主人公も 1 段目の 1 式から。主人公 → 仲間 の順に、街ごとに買えるだけ買う (shopReal)。
  const bag: Bag = { stones: { ...STONES0 }, xp: core.xpForAllyLevel(job, HERO), mateXp: Object.fromEntries(mates.map((m) => [m.id, core.xpForAllyLevel(m.archetype, m.level)])) };
  const p: Party = { label: cfg, job, lv: HERO, gear: gearFrom(job, G1), mates, flee: FLEE, bag };
  shopReal(p, FROM);
  return p;
}

/** あぜみちを出るときの魔石 (sim-early-journey MODE=prep PREPALLY=1 の中央値。値札の魔石で払うように直したあと)。 */
const STONES0: Record<string, number> = JSON.parse(process.env.STONES0 ?? '{"stone-water":20,"stone-earth":17,"stone-fire":7,"stone-wind":4,"stone-void":6}');
const gain = (e: any, cur: any) => score(e) - (cur ? score(eq(cur.id)) : 0);
/** real: その街の店で、部位ごとに 主人公 → 仲間 の順に、払える品のうち いちばん良くなるものを買う。値札は町のテーマの魔石 (shopPriceStones)。 */
function shopReal(p: Party, town: any, matesOnly = false) {
  const bag = p.bag!; const stock = core.townShopStock(town, overlay.towns.indexOf(town), p.job);
  const who = [...(matesOnly ? [] : [{ a: p.job, g: p.gear }]), ...p.mates.map((m) => ({ a: m.archetype, g: m.gear }))];
  // 部位ごとに 1 人 1 品ずつ順に (1 人が魔石を使いきらない)。確定ダメージの武器 (はりのつるぎ) は メタル用なので買わない。
  for (const slot of ['armor', 'weapon', 'shield', 'head', 'feet', 'charm']) for (const w of who) {
    const c = (stock.equipment as string[]).map(eq).filter((e: any) => e && e.slot === slot && !e.fixedDamage && (e.hands ?? 1) === 1 && e.price?.power > 0 && core.canEquip(w.a, e) && gain(e, w.g[e.slot]) > 0)
      .filter((e: any) => core.canPayStones(bag.stones, core.shopPriceStones(stock, e.price, e.element))).sort((a: any, b: any) => gain(b, w.g[b.slot]) - gain(a, w.g[a.slot]))[0];
    if (!c) continue;
    bag.stones = core.payStones(bag.stones, core.shopPriceStones(stock, c.price, c.element)); w.g[c.slot] = { id: c.id, level: 0 };
    (bag.bought ??= {})[town.name] = (bag.bought[town.name] ?? 0) + 1;
  }
}
/** real: 勝ったら 魔石と XP (仲間の Lv も上がる)。 */
/** 勝って落ちた やくそう・そらのしずく (DROPS=1 のとき道で拾って使う。通しプレイでは 道の やくそうの多くが落とし物)。 */
function afterWin(p: Party, killed: string[], r: () => number): { herbs: number; tonics: number } {
  const got = { herbs: 0, tonics: 0 };
  const drops = killed.flatMap((id) => core.rollDrops(id, 10, (r() * 2 ** 32) >>> 0) as string[]);
  if (DROPS) for (const d of drops) { if (d === 'herb') got.herbs++; if (d === 'sky-dew') got.tonics++; }
  const bag = p.bag; if (!bag) return got;
  for (const d of drops) if (core.isStoneId(d)) bag.stones[d] = (bag.stones[d] ?? 0) + 1;
  const xp = core.splitBattleXp(killed.reduce((n: number, id: string) => n + core.battleXpFor(id), 0), 1 + p.mates.length);
  bag.xp += xp; p.lv = core.jobLevelFromXp(bag.xp, p.job);
  for (const m of p.mates) { bag.mateXp[m.id] = (bag.mateXp[m.id] ?? 0) + xp; m.level = core.jobLevelFromXp(bag.mateXp[m.id]!, m.archetype); }
  return got;
}
function afterWipe(p: Party, r: () => number) {
  const bag = p.bag; if (!bag) return;
  for (const id of core.rollDefeatLoss(bag.stones, 10, (r() * 2 ** 32) >>> 0)) bag.stones[id] = Math.max(0, (bag.stones[id] ?? 0) - 1);
}

// ─── 1 戦 ───
const SKILLS_ITEM = (id: string, kind: string) => !!core.ITEMS[id]?.battle?.effects.some((e: any) => e.kind === kind);
const isAoe = (k: string) => !!SKILLS[k]?.effects.some((e: any) => e.target === 'allEnemies' && (e.kind === 'damage' || e.kind === 'fixedDamage'));
const abilitiesOf = (id: string) => { const d = core.MONSTERS_BY_ID[id]; return d?.abilities ?? (d?.ability ? [d.ability] : []); };
/** にげたい戦い: 群れ、回復役、または 主人公より速い敵 (逃げにくい = 長引く前に)。 */
/** にげたい戦い: 群れ、または はめつのうた の敵。回復役 (1 体でも) からも にげる。FLEEHEAL=0 なら回復役とは たたかう。 */
const FLEE_ALL = process.env.FLEE === 'all';
const wantsFlee = (s: any) => { if (FLEE_ALL) return true; const es = (s.enemies ?? [s.monster]).filter((e: any) => e.hp > 0); return es.length >= (FLEE_BIG || FLEE_NORMAL ? 3 : 2) || !FLEE_BIG && (!FLEE_NORMAL || es.length >= 2) && es.some((e: any) => (process.env.FLEEHEAL !== '0' && abilitiesOf(e.monsterId ?? s.monsterId).includes('healer')) || (core.MONSTERS_BY_ID[e.monsterId]?.debuffs ?? []).some((d: any) => d.status === 'doomMark')); };
interface Carry { hp?: number; mp?: number; mates: Record<string, number>; matesMp: Record<string, number> }
let fightNo = 0;
/** o.focus = 受注中の討伐の敵 (questEncounterFocus と同じ)。o.boss = ストーリー戦 (にげられない・1 体)。 */
function fight(p: Party, region: number, seed: number, carry: Carry, herbs: number, items: Record<string, number>, flee: boolean, tonics = 0, o: { focus?: string[]; boss?: string; weak?: boolean } = {}) {
  const tier = core.tierForRegion(region);
  const members = partyMembers(p.mates.map((m) => ({ id: m.id, name: m.id, archetype: m.archetype, level: m.level, gear: m.gear })), p.lv, { hp: carry.mates, mp: carry.matesMp });
  let s: any = startBattle(p.job, p.lv, 1, 'hero', tier, seed >>> 0, herbs, carry.hp !== undefined ? { hp: carry.hp, mp: carry.mp } : undefined, {
    tonics, vitalsVariance: BATTLE_TUNING.monsterVitalsVariance, gear: p.gear, battleItems: { ...items },
    ...(o.boss ? { monsterId: o.boss, extraEnemies: 0, story: { canFlee: false } } : { affinity: core.regionFavorAffinity(tier, region), focus: o.focus ?? [], band: core.bandForRegion(region), group: { partySize: 1 + members.length } }),
  });
  // ターンの乱数は 戦いごとに別 (edge は毎ターン新しい種。置かれた敵と同じ seed でも 同じ戦いをくり返さない)。
  s = { ...s, seed: (seed ^ Math.imul(++fightNo, 0x9e3779b1)) >>> 0, allies: [s.player, ...members.map((m: any) => m.combatant)], enemies: s.enemies ?? [s.monster] };
  const first = (s.enemies as any[]).map((e) => e.monsterId ?? s.monsterId).sort().join('+');
  // FLEE=smart: 3 体以上に加えて、2 体でも 主人公の HP が 6 割を切っているか 仲間が倒れていれば にげる (ふつうに戦う人の手)。
  const hurt = (FLEE_SMART || FLEE_NORMAL) && (s.enemies as any[]).length >= 2 && (s.player.hp < s.player.maxHp * 0.6 || s.allies.slice(1).some((a: any) => a.hp <= 0));
  const tryFlee = flee && (wantsFlee(s) || hurt);
  let fleeFails = 0, turns = 0;
  for (let i = 0; i < 80 && s.outcome === 'ongoing'; i++) {
    turns++;
    const living = s.enemies.filter((e: any) => e.hp > 0); const hero = s.player;
    if (tryFlee && hero.hp > 0) { const before = s; s = resolveTurnMulti(s, 'flee', undefined, 0, 0); if (s.outcome === 'ongoing' || s.outcome === 'lose') fleeFails++; void before; continue; }
    if (HERO_PLAIN && hero.hp > 0) {
      const alive = s.allies.filter((a: any) => a.hp > 0); const low = [...alive].sort((a: any, b: any) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
      s = s.herbs > 0 && low && low.hp < low.maxHp * 0.4 ? resolveTurnMulti(s, 'herb', undefined, 0, alive.indexOf(low)) : resolveTurnMulti(s, 'attack', undefined, 0, 0);
      continue;
    }
    const its = Object.entries(s.battleItems ?? {}).filter(([, n]: any) => n > 0).map(([id]) => id);
    // 中ボスの弱点 (o.weak): 前ぶれが出たら ぼうぎょ、よわりぐさ (攻撃↓) が切れていれば かがせる、あとは 水の どうぐ (D-MIDBOSS-001 の攻め方)。
    if (o.weak && hero.hp > 0) {
      const boss = living[0]; const step = boss && core.upcomingStep(core.MONSTERS_BY_ID[boss.monsterId], boss);
      // 止められる大技 (broken) の前ぶれなら 水を当てて止める。止められない大技なら ぼうぎょ (WEAKGUARD=0 で しない)。
      const water = its.find((id) => SKILLS_ITEM(id, 'fixedDamage'));
      if (step?.tell && boss.pattern?.told && step.broken && water) { s = resolveTurnMulti(s, 'item', undefined, 0, 0, water); continue; }
      if (process.env.WEAKGUARD !== '0' && step?.tell && boss.pattern?.told && step.target === 'all') { s = resolveTurnMulti(s, 'guard', undefined, 0, 0); continue; }
      const down = its.find((id) => SKILLS_ITEM(id, 'status') && !(boss?.statuses ?? []).some((x: any) => x.id === 'atkDown'));
      const hit = its.find((id) => SKILLS_ITEM(id, 'fixedDamage'));
      if (down && hero.hp >= hero.maxHp * 0.45) { s = resolveTurnMulti(s, 'item', undefined, 0, 0, down); continue; }
      if (hit && hero.hp >= hero.maxHp * 0.45) { s = resolveTurnMulti(s, 'item', undefined, 0, 0, hit); continue; }
    }
    const rev = its.find((id) => core.itemTargetsDownAlly(id));
    if (rev && s.allies.some((a: any) => a.hp <= 0)) { s = resolveTurnMulti(s, 'item', undefined, 0, 0, rev); continue; }
    const pot = its.filter((id) => core.itemHealAmount(id) > 0 && !core.itemTargetsDownAlly(id)).sort((a, b) => core.itemHealAmount(b) - core.itemHealAmount(a))[0];
    const alive = s.allies.filter((a: any) => a.hp > 0); const low = [...alive].sort((a: any, b: any) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
    if (pot && low && low.hp < low.maxHp * 0.4) { s = resolveTurnMulti(s, 'item', undefined, 0, alive.indexOf(low), pot); continue; }
    if (s.herbs > 0 && low && low !== hero && low.hp < low.maxHp * 0.35 && hero.hp >= hero.maxHp * 0.45) { s = resolveTurnMulti(s, 'herb', undefined, 0, alive.indexOf(low)); continue; }
    const aoe = s.playerSkills.findIndex((k: any) => isAoe(k.kind));
    if (living.length >= 2 && aoe >= 0 && hero.mp >= skillMpCostOf(hero) && !(s.herbs > 0 && hero.hp < hero.maxHp * 0.45)) { s = resolveTurnMulti(s, 'skill', undefined, aoe, 0); continue; }
    const tgt = living.reduce((a: any, b: any) => (b.hp < a.hp ? b : a));
    const view: any = { ...s, monster: tgt }; delete view.allies; delete view.enemies;
    let a = autoBattleAction(view);
    if (living.some((e: any) => e.charging) && a.command !== 'skill') a = { command: 'guard', skillIndex: 0 };
    const selfAim = a.command === 'herb' || a.command === 'tonic' || (a.command === 'skill' && core.skillTargetsOneAlly(s.playerSkills[a.skillIndex]?.kind ?? ''));
    s = resolveTurnMulti(s, a.command, undefined, a.skillIndex, selfAim ? 0 : living.indexOf(tgt));
  }
  const mates: Record<string, number> = { ...carry.mates }, matesMp: Record<string, number> = { ...carry.matesMp }, matesMax: Record<string, number> = {};
  members.forEach((m: any, i: number) => { mates[m.id] = s.allies[i + 1].hp; matesMp[m.id] = s.allies[i + 1].mp; matesMax[m.id] = m.combatant.maxHp; });
  for (const m of p.mates) if (!(m.id in mates)) mates[m.id] = 0;
  const killed = s.outcome === 'win' ? (s.enemies as any[]).map((e) => e.monsterId ?? s.monsterId) : [];
  return { outcome: s.outcome as string, group: first, killed, fleeFails, turns, herbsLeft: s.herbs, tonicsLeft: s.tonics, itemsLeft: { ...(s.battleItems ?? {}) }, maxHp: s.player.maxHp, matesMax,
    carry: { hp: s.player.hp, mp: s.player.mp, mates, matesMp } as Carry };
}

// ─── 道を越える ───
function poisson(lam: number, r: () => number) { const L = Math.exp(-lam); let k = 0, q = 1; do { k++; q *= r(); } while (q > L); return k - 1; }
const HERB = core.itemHealAmount('herb');
function fieldHeal(p: Party, c: Carry, maxHp: number, herbs: number): number {
  // 回復役の仲間は とくぎで (MP があるうち)、のこりは やくそう。HP 50% を切った人だけ。
  const maxOf = (m: any) => core.partyMemberCombatant({ ...m, name: m.id }, p.lv).maxHp;
  for (const m of p.mates) {
    if (!(c.mates[m.id]! > 0)) continue;
    const cm = core.partyMemberCombatant({ ...m, name: m.id }, p.lv, { hp: c.mates, mp: c.matesMp });
    const heals = process.env.FIELDSKILL === '0' ? [] : core.skillsForJob(m.archetype, m.level).map((k: any) => k.kind).filter((k: string) => core.isPureHealSkill(k));
    for (let rep = 0; rep < 4 && heals.length; rep++) {
      const hurt = [c.hp! / maxHp, ...p.mates.map((x) => (c.mates[x.id]! > 0 ? c.mates[x.id]! / maxOf(x) : 1))];
      if (Math.min(...hurt) >= 0.6) break;
      const k = heals.find((x: string) => SKILLS[x].effects.some((e: any) => e.target === 'allAllies')) ?? heals[0]; const cost = core.skillMpCostOf(cm, k); if (cm.mp < cost) break;
      cm.mp -= cost; c.matesMp[m.id] = cm.mp;
      const eff = SKILLS[k].effects.find((e: any) => e.kind === 'heal'); const all = eff.target === 'allAllies';
      const who = all ? [-1, ...p.mates.map((_, j) => j)] : [hurt.indexOf(Math.min(...hurt)) - 1];
      for (const j of who) { if (j < 0) c.hp = Math.min(maxHp, c.hp! + Math.round(maxHp * (eff.ratio ?? 0)) + (eff.amount ?? 0)); else { const x = p.mates[j]!; if (c.mates[x.id]! > 0) c.mates[x.id] = Math.min(maxOf(x), c.mates[x.id]! + Math.round(maxOf(x) * (eff.ratio ?? 0)) + (eff.amount ?? 0)); } }
    }
  }
  while (herbs > 0 && c.hp! <= maxHp * HEALTO - HERB / 2) { c.hp = Math.min(maxHp, c.hp! + HERB); herbs--; }
  for (const m of p.mates) { const mx = maxOf(m); while (herbs > 0 && c.mates[m.id]! > 0 && c.mates[m.id]! <= mx * HEALTO - HERB / 2) { c.mates[m.id] = Math.min(mx, c.mates[m.id]! + HERB); herbs--; } }
  return herbs;
}
/** MP が 3 割を切った 回復役の仲間に、フィールドで そらのしずく (最大 MP の半分)。 */
function fieldTonic(p: Party, c: Carry, tonics: number): number {
  for (const m of p.mates) {
    if (tonics <= 0 || !(c.mates[m.id]! > 0)) continue;
    if (!core.skillsForJob(m.archetype, m.level).some((k: any) => core.isPureHealSkill(k.kind))) continue;
    const cm = core.partyMemberCombatant({ ...m, name: m.id }, p.lv, { hp: c.mates, mp: c.matesMp });
    if (cm.mp < cm.maxMp * 0.3) { c.matesMp[m.id] = Math.min(cm.maxMp, cm.mp + Math.round(cm.maxMp * BATTLE_TUNING.tonicMpRatio)); tonics--; }
  }
  return tonics;
}
interface Crossing { wipes: number; returns: number; power: number; fights: number; fled: number; crossed: boolean; groups: Record<string, [number, number, number, number]>; legs: Record<number, [number, number]> }
function cross(p: Party, r: () => number): Crossing {
  const out: Crossing = { wipes: 0, returns: 0, power: 0, fights: 0, fled: 0, crossed: false, groups: {}, legs: {} };
  let leg = 0; // いまいる街 = LEGS[leg] の出発点 (負けたらここへ戻る)
  let down: string[] = []; // 街へ引きかえしたとき倒れたままの仲間 (全滅なら全員起きる。ほこらの街なら起こす)
  // 置かれた敵 (edge の tileEncounter: マス + 30 分枠): 同じ枠のうちに 同じ道を歩きなおすと、同じマスで同じ群れに会う。
  // 勝ったマスは その枠では出ない (defeated)。にげた・負けたマスは また出る。WINDOW_TRIES 回の出なおしで枠が変わる (0 = 毎回ちがう敵)。
  let placed = new Map<string, { n: number; seeds: number[]; won: Set<number> }>();
  for (let attempt = 0; attempt < MAXTRY && !out.crossed; attempt++) {
    if (WINDOW_TRIES <= 0 || attempt % WINDOW_TRIES === 0) placed = new Map();
    // 倒れた仲間がいれば、いちばん近い うしろの ほこら の街まで戻って起こす (戻り道は tier1 か、いま来た道。戦いは数えない)。
    if (down.length) { for (let j = leg; j >= 0; j--) if (SHRINES.has(ROUTE[j].name)) { leg = j; down = []; out.power += core.shrinePriceAt(ROUTE[j].x, ROUTE[j].y); break; } }
    let c: Carry = { mates: Object.fromEntries(down.map((id) => [id, 0])), matesMp: {} }; down = []; let herbs = HERBS, tonics = TONICS; out.power += 2 * HERBS + 3 * TONICS; // 街を出るたびに やくそう・しずくを買いなおす
    let items: Record<string, number> = HIDAMARI ? { 'hidamari-shizuku': HIDAMARI } : {}; out.power += 9 * HIDAMARI;
    let purse = SORTIE_P;
    let end: 'ok' | 'wipe' | 'back' = 'ok';
    for (; leg < LEGS.length && end === 'ok'; ) {
      const L = LEGS[leg]!; const total = L.segs.reduce((a, g) => a + g.enc, 0); let done = 0;
      for (const [si, g] of L.segs.entries()) {
        const key = `${leg}:${si}`; let pl = placed.get(key);
        if (!pl) { const n = poisson(g.enc, r); pl = { n, seeds: Array.from({ length: n }, () => (r() * 2 ** 32) >>> 0), won: new Set() }; placed.set(key, pl); }
        for (let k = 0; k < pl.n && end === 'ok'; k++) {
          if (pl.won.has(k)) continue;
          const f = fight(p, g.region, pl.seeds[k]!, c, herbs, items, p.flee, tonics); tonics = f.tonicsLeft;
          if (f.outcome === 'win') pl.won.add(k);
          if ((process.env.TRACE && attempt === 0) || (process.env.TRACE_GROUP && f.group === process.env.TRACE_GROUP)) console.log(`   r${g.region} ${f.group} ${f.outcome} 回り込まれ ${f.fleeFails} ${f.turns}t HP ${f.carry.hp}/${f.maxHp} 仲間 ${p.mates.map((m) => `${f.carry.mates[m.id]}/${f.matesMax[m.id] ?? '-'}`).join(' ')} やくそう ${f.herbsLeft}`);
          const st = (out.groups[process.env.SHOW_GROUPS === 'region' ? `r${g.region}(t${g.tier})` : g.tier >= 2 ? f.group : 't1'] ??= [0, 0, 0, 0]); st[0]++;
          const lg = (out.legs[leg] ??= [0, 0]); lg[0]++; if (f.outcome === 'lose') lg[1]++;
          if (f.outcome === 'fled') { out.fled++; st[2]++; c = f.carry; items = f.itemsLeft; herbs = fieldHeal(p, c, f.maxHp, f.herbsLeft); tonics = fieldTonic(p, c, tonics); continue; }
          out.fights++; out.power += 1; herbs = f.herbsLeft; items = f.itemsLeft; const rewarded = purse >= 1; purse = Math.max(0, purse - 1);
          if (f.outcome === 'lose') { out.wipes++; st[3]++; afterWipe(p, r); end = 'wipe'; break; }
          if (f.outcome === 'win') { st[1]++; if (rewarded) { const got = afterWin(p, f.killed, r); herbs += got.herbs; tonics += got.tonics; } }
          c = f.carry; if (process.env.DIAG_REVIVE) for (const m of p.mates) if (!(c.mates[m.id]! > 0)) delete c.mates[m.id]; // 診断用: 倒れた仲間を毎戦 起こす
          herbs = fieldHeal(p, c, f.maxHp, herbs); tonics = fieldTonic(p, c, tonics);
          // 道の半分より前で やくそうが尽き HP が 半分を切ったら引きかえす (後半なら先の街のほうが近い)。
          if (ROADREST && herbs <= REST_HERBS && c.hp! < f.maxHp * 0.5 && done < total / 2) end = 'back';
          // CAREFUL=1: 道の前半で 仲間が倒れたら、街へ引きかえす (先へ進むより近い。倒れた仲間は ほこらでしか起きないが、生きている人は全快)。
          if (process.env.CAREFUL && end === 'ok' && p.mates.some((m) => !(c.mates[m.id]! > 0)) && done < total / 2) end = 'back';
          // RETREAT=0.55: 通しプレイの人の手。道の前半で 主人公が 55% を切ったら引きかえす (やくそうが残っていても)。
          if (process.env.RETREAT && end === 'ok' && c.hp! < f.maxHp * Number(process.env.RETREAT) && done < total / 2) end = 'back';
        }
        done += g.enc;
        if (end !== 'ok') break;
      }
      if (end === 'ok' && p.bag) shopReal(p, ROUTE[leg + 1]);
      if (end === 'ok') { leg++; c = { mates: Object.fromEntries(Object.entries(c.mates).filter(([, v]) => v <= 0)), matesMp: {} }; // 街のマス: 生きている人は全快、倒れた仲間は倒れたまま
        out.power += 2 * Math.max(0, HERBS - herbs) + 3 * Math.max(0, TONICS - tonics); herbs = Math.max(herbs, HERBS); tonics = Math.max(tonics, TONICS); purse = SORTIE_P; // 着いた街で やくそう・しずくを買いたす (1 日の投稿でパワーが戻る)
        // 着いた街に ほこら があれば 倒れた仲間を起こす (通しプレイの きつつき と同じ)。
        const t = ROUTE[leg]; if (SHRINES.has(t.name) && Object.keys(c.mates).length) { out.power += core.shrinePriceAt(t.x, t.y); c = { mates: {}, matesMp: {} }; } }
    }
    if (end === 'back') { out.returns++; down = p.mates.filter((m) => !(c.mates[m.id]! > 0)).map((m) => m.id); }
    if (end === 'ok') out.crossed = true;
  }
  return out;
}
// ─── 4 章 (かすみのまわり) ───
/** 4 章の依頼 (dev のデータ): 討伐は focus で出やすい (questEncounterFocus と同じ)、魔石は落ちたものを数える。井戸の こけスライムは ストーリー戦 1 体。 */
const HUB_KILLS: Record<string, number> = { 'gale-raven': 4, 'kiri-mimizuku': 3 };
const HUB_STONES: Record<string, number> = { 'stone-wind': 3, 'stone-earth': 2 };
interface Hub { arrive: Record<string, number>; bought: number; wipes: number; fights: number; fled: number; trips: number; shrineP: number; done: boolean; downs: number; boss: Record<string, number>; lv: number; mateLv: number[]; stones: Record<string, number> }
function hub(p: Party, r: () => number): Hub {
  const town = ROUTE[ROUTE.length - 1]; const region = town.region;
  // nat・t1 も 4 章では魔石と XP を数える (買い物はしない = 装備はそのまま)。
  p.bag ??= { stones: {}, xp: core.xpForAllyLevel(p.job, p.lv), mateXp: Object.fromEntries(p.mates.map((m) => [m.id, core.xpForAllyLevel(m.archetype, m.level)])) };
  p.bag.arrive = { ...p.bag.stones };
  const out: Hub = { arrive: {}, bought: 0, wipes: 0, fights: 0, fled: 0, trips: 0, shrineP: 0, done: false, downs: 0, boss: {}, lv: 0, mateLv: [], stones: {} };
  const kills: Record<string, number> = {}; const need = () => Object.entries(HUB_KILLS).filter(([id, n]) => (kills[id] ?? 0) < n).map(([id]) => id);
  const stonesOk = () => Object.entries(HUB_STONES).every(([id, n]) => (p.bag?.stones[id] ?? 0) >= n);
  // 井戸の こけスライム (ストーリー戦、全快から)
  { const f = fight(p, region, (r() * 2 ** 32) >>> 0, { mates: {}, matesMp: {} }, HERBS, {}, false, 0, { boss: 'moss-slime' }); out.fights++; if (f.outcome === 'lose') { out.wipes++; afterWipe(p, r); } else afterWin(p, f.killed, r); }
  for (let trip = 0; trip < 40 && (need().length || !stonesOk()); trip++) {
    out.trips++;
    let c: Carry = { mates: {}, matesMp: {} }; let herbs = HERBS, tonics = TONICS; let items: Record<string, number> = { 'hidamari-shizuku': 2 };
    for (let k = 0; k < 30 && (need().length || !stonesOk()); k++) {
      const f = fight(p, region, (r() * 2 ** 32) >>> 0, c, herbs, items, p.flee, tonics, { focus: need() }); tonics = f.tonicsLeft; items = f.itemsLeft;
      if (f.outcome === 'fled') { out.fled++; c = f.carry; herbs = fieldHeal(p, c, f.maxHp, f.herbsLeft); tonics = fieldTonic(p, c, tonics); continue; }
      out.fights++; herbs = f.herbsLeft;
      if (f.outcome === 'lose') { out.wipes++; afterWipe(p, r); break; } // 街へ戻る (全員 全快・倒れた仲間も起きる)
      if (f.outcome === 'win') { afterWin(p, f.killed, r); for (const id of f.killed) kills[id] = (kills[id] ?? 0) + 1; }
      c = f.carry; herbs = fieldHeal(p, c, f.maxHp, herbs); tonics = fieldTonic(p, c, tonics);
      // 仲間が倒れたら 街へ戻って ほこら (12P)。やくそうが尽きて HP が半分を切っても戻る。
      // HUBBACK=all: 仲間が みんな倒れるまで つづける (通しプレイの人の手。ほこらは高いので)。
      if (process.env.HUBBACK === 'all' ? p.mates.every((m) => !(c.mates[m.id]! > 0)) : p.mates.some((m) => !(c.mates[m.id]! > 0))) { out.downs++; out.shrineP += core.shrinePriceAt(town.x, town.y); break; }
      if (herbs === 0 && c.hp! < f.maxHp * 0.5) break;
    }
    if (p.label === 'real') shopReal(p, town);
  }
  out.done = !need().length && stonesOk();
  out.arrive = p.bag.arrive ?? {}; out.bought = p.bag.bought?.[town.name] ?? 0;
  out.lv = p.lv; out.mateLv = p.mates.map((m) => m.level); out.stones = { ...(p.bag?.stones ?? {}) };
  // 中ボス きんのとうろう の 1 回目 (全快から・やくそう 5・そらのしずく 1)。力押しは どうぐなし・前ぶれを読まない。
  // 弱点は 町の店で買える よわりぐさ 2・みずでっぽう 3 と、前ぶれで ぼうぎょ。BOSS_N 回ずつ (別の乱数) 試して勝った割合。
  const n = Number(process.env.BOSS_N ?? 1);
  for (const [k, items] of [['brute', {}], ['weak', { 'yowari-gusa': 2, 'mizu-deppou': 3 }]] as const) {
    let w = 0; for (let i = 0; i < n; i++) if (fight(p, region, (r() * 2 ** 32) >>> 0, { mates: {}, matesMp: {} }, 5, { ...items }, false, 1, { boss: 'golden-lantern', weak: k === 'weak' }).outcome === 'win') w++;
    out.boss[k] = w / n;
  }
  return out;
}

/** 入口 (REGION_ONLY) の 1 戦の勝率。全快から・やくそう 5・ひだまりのしずく 2、にげない。 */
/** ENTRY_FOCUS=dusk-bat なら その敵が出やすい 1 戦 (questEncounterFocus と同じ。全快から 1 体ずつの強さを道の式で見る)。 */
function entryWin(p: Party, r: () => number, region: number, n: number) {
  // ENTRY_ONLY=dusk-bat なら その敵 1 体だけ (群れなし・にげない)。全快から 1 体の強さ。
  const focus = process.env.ENTRY_ONLY ? { boss: process.env.ENTRY_ONLY } : process.env.ENTRY_FOCUS ? { focus: [process.env.ENTRY_FOCUS] } : {};
  let w = 0, k = 0; for (let i = 0; i < n; i++) { const f = fight(p, region, (r() * 2 ** 32) >>> 0, { mates: {}, matesMp: {} }, Number(process.env.ENTRY_HERBS ?? 5), { 'hidamari-shizuku': Number(process.env.ENTRY_HIDAMARI ?? 2) }, false, 0, focus);
    if (process.env.TRACE_ENTRY) console.log(`   entry ${f.group} ${f.outcome} ${f.turns}t HP ${f.carry.hp}/${f.maxHp} 仲間 ${p.mates.map((m) => `${f.carry.mates[m.id]}/${f.matesMax[m.id] ?? '-'}`).join(' ')} やくそう ${f.herbsLeft} どうぐ ${JSON.stringify(f.itemsLeft)}`); if (f.outcome === 'win') w++; if (f.outcome === 'win' || f.outcome === 'lose') k++; }
  return { w, k };
}

if (process.env.PER_MONSTER) {
  // 入口の地方で、全快から 1 体ずつ (群れなし) の勝率。どの敵が壁かを見る。
  const r = core.createRng(99); const out: string[] = [];
  for (const m of core.randomPool(2)) { let w = 0, k = 0, t = 0; for (let i = 0; i < Number(process.env.PER_MONSTER); i++) { const p = partyOf(CFGS[0]!, r);
    const members = partyMembers(p.mates.map((x) => ({ id: x.id, name: x.id, archetype: x.archetype, level: x.level, gear: x.gear })), p.lv, {});
    let s: any = startBattle(p.job, p.lv, 1, 'hero', 2, (r() * 2 ** 32) >>> 0, 5, undefined, { tonics: 0, vitalsVariance: BATTLE_TUNING.monsterVitalsVariance, gear: p.gear, monsterId: m.id, extraEnemies: 0 });
    s = { ...s, allies: [s.player, ...members.map((x: any) => x.combatant)], enemies: s.enemies ?? [s.monster] };
    for (let j = 0; j < 80 && s.outcome === 'ongoing'; j++) { const view: any = { ...s, monster: s.enemies[0] }; delete view.allies; delete view.enemies; const a = autoBattleAction(view); s = resolveTurnMulti(s, a.command, undefined, a.skillIndex, 0); t++; }
    if (s.outcome === 'win') w++; if (s.outcome === 'win' || s.outcome === 'lose') k++; }
    out.push(`${m.id} ${(100 * w / Math.max(1, k)).toFixed(0)}% ${(t / Number(process.env.PER_MONSTER)).toFixed(1)}t`); }
  console.log(`1 体ずつ (${CFGS[0]}): ${out.join(' | ')}`);
}
const t2steps = LEG.segs.filter((g) => g.tier >= 2).reduce((a, g) => a + g.enc, 0);
console.log(`道 あぜみち→どんぐり ${LEG.steps} 歩: ${LEG.segs.map((g) => `r${g.region}(t${g.tier}) 遭遇 ${g.enc.toFixed(1)}`).join(' / ')}  tier2 の遭遇の期待値 ${t2steps.toFixed(1)}`);
console.log(`よく出る敵 r50 ${core.regionFavoredMonster(2, 50)?.id} r42 ${core.regionFavoredMonster(2, 42)?.id}`);
console.log(`HERO=${HERO} 仲間=${process.env.MATES ? MATES.join('/') : `ギルド (Lv${core.recruitTierLevel(core.tierForRegion(FROM.region), core.bandForRegion(FROM.region))}〜)`} HERBS=${HERBS} TONICS=${TONICS} FLEE=${FLEE} ROUTE=${ROUTE.map((t: any) => t.name).join('→')} ほこら=${[...SHRINES].join(',') || 'なし'} CAREFUL=${!!process.env.CAREFUL} TRIALS=${TRIALS}`);
const REG = Number(process.env.REGION_ONLY ?? 50);
for (const cfg of CFGS) {
  if (process.env.BOSS_ONLY) {
    // 中ボスだけ: かすみに着いたときの 3 人 (Lv は HERO と ギルドの Lv + 4 章の戦いで上がるぶん BOSS_LV)。装備は 道で買えたもの。
    const r3 = core.createRng(cfg.length * 131 + 9); const res = { brute: 0, weak: 0 }; let k = 0;
    for (let t = 0; t < TRIALS; t++) { const p = partyOf(cfg, r3); if (p.bag) for (const town of ROUTE.slice(1)) shopReal(p, town);
      const up = Number(process.env.BOSS_LV ?? 1); p.lv += up; for (const m of p.mates) m.level += up;
      for (const [key, items] of [['brute', {}], ['weak', JSON.parse(process.env.WEAKITEMS ?? '{"yowari-gusa":2,"mizu-deppou":3}')]] as const) {
        if (fight(p, ROUTE[ROUTE.length - 1].region, (r3() * 2 ** 32) >>> 0, { mates: {}, matesMp: {} }, 5, { ...items }, false, 1, { boss: process.env.BOSS_ID ?? 'golden-lantern', weak: key === 'weak' }).outcome === 'win') res[key]++; }
      k++; }
    console.log(`   中ボス (${k} 回, Lv ${HERO}+${process.env.BOSS_LV ?? 1}): 力押し ${(100 * res.brute / k).toFixed(0)}% 弱点 ${(100 * res.weak / k).toFixed(0)}%`);
    continue;
  }
  const r = core.createRng(cfg.length * 7919 + 17);
  const runs: Crossing[] = []; let ew = 0, ek = 0; const groups: Record<string, number[]> = {};
  for (let t = 0; t < TRIALS; t++) { const p = partyOf(cfg, r); const x = cross(p, r); runs.push(x); const e = entryWin(p, r, REG, 4); ew += e.w; ek += e.k;
    for (const [g, v] of Object.entries(x.groups)) { const a = (groups[g] ??= [0, 0, 0, 0]); v.forEach((n, i) => (a[i]! += n)); } }
  const avg = (f: (x: Crossing) => number) => runs.reduce((a, x) => a + f(x), 0) / runs.length;
  const pct = (v: number[], q: number) => [...v].sort((a, b) => a - b)[Math.floor(v.length * q)]!;
  console.log(`${cfg}: 全滅/越え ${avg((x) => x.wipes).toFixed(2)} (中央 ${pct(runs.map((x) => x.wipes), 0.5)}, 9割 ${pct(runs.map((x) => x.wipes), 0.9)}) 戻り ${avg((x) => x.returns).toFixed(2)} | P/越え ${avg((x) => x.power).toFixed(0)} (戦い ${avg((x) => x.fights).toFixed(1)}・にげた ${avg((x) => x.fled).toFixed(1)}) | 越えられない ${(100 * runs.filter((x) => !x.crossed).length / runs.length).toFixed(1)}% | 1 回の出発で越える ${(100 * runs.filter((x) => x.crossed).length / Math.max(1, runs.reduce((a, x) => a + x.wipes + x.returns + (x.crossed ? 1 : 0), 0))).toFixed(1)}% | 入口 r${REG} の 1 戦 ${(100 * ew / Math.max(1, ek)).toFixed(1)}% | tier2 の遭遇あたり全滅 ${(100 * Object.entries(groups).filter(([g]) => g !== 't1').reduce((a, [, v]) => a + v[3]!, 0) / Math.max(1, Object.entries(groups).filter(([g]) => g !== 't1').reduce((a, [, v]) => a + v[0]!, 0))).toFixed(1)}%`);
  if (process.env.HUB) {
    const hs: Hub[] = []; const r2 = core.createRng(cfg.length * 31 + 5);
    for (let t = 0; t < TRIALS; t++) { const p = partyOf(cfg, r2); const x = cross(p, r2); if (x.crossed) hs.push(hub(p, r2)); }
    const a = (f: (h: Hub) => number) => (hs.reduce((s, h) => s + f(h), 0) / Math.max(1, hs.length));
    const med = (v: number[]) => [...v].sort((x, y) => x - y)[v.length >> 1] ?? 0;
    console.log(`   4 章 かすみ (${hs.length} 回): 全滅 ${a((h) => h.wipes).toFixed(2)} (9割 ${[...hs.map((h) => h.wipes)].sort((x, y) => x - y)[Math.floor(hs.length * 0.9)] ?? 0}) 戦い ${a((h) => h.fights).toFixed(1)} にげた ${a((h) => h.fled).toFixed(1)} 出かけ ${a((h) => h.trips).toFixed(1)} 仲間が倒れて戻る ${a((h) => h.downs).toFixed(1)} (ほこら ${a((h) => h.shrineP).toFixed(0)}P) 終わらない ${(100 * hs.filter((h) => !h.done).length / Math.max(1, hs.length)).toFixed(0)}%`);
    const st = (k: string) => med(hs.map((h) => h.arrive[k] ?? 0));
    console.log(`   かすみに着いた魔石 (中央): 地 ${st('stone-earth')} 水 ${st('stone-water')} 火 ${st('stone-fire')} 風 ${st('stone-wind')} 空 ${st('stone-void')} | かすみの店で買えた品 ${a((h) => h.bought).toFixed(1)}`);
    console.log(`   中ボス 1 回目: 力押し ${(100 * a((h) => h.boss.brute ?? 0)).toFixed(0)}% 弱点 ${(100 * a((h) => h.boss.weak ?? 0)).toFixed(0)}% | 主人公 Lv ${med(hs.map((h) => h.lv))} 仲間 Lv ${med(hs.map((h) => h.mateLv[0] ?? 0))}/${med(hs.map((h) => h.mateLv[1] ?? 0))}`);
  }
  // 区間ごとの全滅 (越え 1 回あたり)。
  console.log(`   区間の全滅/越え: ${LEGS.map((_, i) => `${ROUTE[i].name.slice(0, 3)}→${ROUTE[i + 1].name.slice(0, 3)} ${avg((x) => x.legs[i]?.[1] ?? 0).toFixed(2)}`).join(' / ')}`);
  if (process.env.SHOW_GROUPS) for (const [g, [n, w, f, l]] of Object.entries(groups).sort((a, b) => b[1][0]! - a[1][0]!).slice(0, 16)) console.log(`   ${g}: ${n} 勝 ${w} 逃 ${f} 全滅 ${l} (${(100 * l / n).toFixed(1)}%)`);
}
