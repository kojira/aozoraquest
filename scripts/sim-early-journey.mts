/**
 * **本当の序盤を歩く sim** (D-EARLY-003)。ふたば → ほむら → こだま → あぜみち → どんぐり を、本物のプレイヤーと同じ条件で歩く。
 *
 * これまでの sim (sim-party・eg-*) は「4 人・ふつうに着く Lv」で 1 戦を測っていたので、tier1 は 100% と出ていた。
 * 実際は 1 人で始まり、仲間の枠は冒険者ランク (adventurer-rank.ts) でしか開かない。仲間はその街のギルドの Lv
 * (recruitTierLevel + 0〜2) で入り、装備は渡さなければ無い。店はその街で売っている品だけ。この sim はそれを再現する。
 *
 * - 道: 街から街への最短の道 (歩ける マス) を地方ごとに区切り、地形の遭遇率の合計 (期待値) をポアソンで引く。ふたばの 8 マス以内は そらいろスライム。
 * - 街の用事: 本編とギルドの依頼 (PLAN)。討伐は依頼の敵が出やすい (edge と同じ focus)。ギルドの依頼を報告すると冒険者ランクを数える。
 * - 街のマスで全快。負けると最後の街へ戻り全員全快・魔石を 2 個落とす (rollDefeatLoss の 1 回ぶん)。道で負けたら その道を はじめから。
 *   ROADREST=1: 道で HP 35% を切り やくそうも無ければ、出た街へ戻って休む (全滅には数えない)。
 * - 1 日 POSTS 投稿 (パワー +POSTS、POSTXP=1 なら投稿の XP も)。新しい街に着くたびと、パワーが尽きたとき 1 日すすむ。
 * - MODE=prep: 店で その段の装備を買い、やくそうを 8 個まで持つ。中ボスには弱点のどうぐを 3 つ持ち、前ぶれを見て投げる。
 *   MODE=unprep: 何も買わない。PREPALLY=1: 仲間にも武器と胴を買って渡す。
 *
 * 使い方 (dev の管理データを使う):
 *   for n in characters monsters monsterArt items casino npcs shops quests scenario story interiors dialogue; do node scripts/admin-data.mjs get $n > /tmp/w/$n.json; done
 *   (map は com.atproto.repo.listRecords の出力を /tmp/w/map.json に置く。無ければ同梱の地図)
 *   WORLD_DIR=/tmp/w MODE=prep PREPALLY=1 ROADREST=1 TRIALS=3 pnpm --filter @aozoraquest/core sim:early-journey
 * 出力: 区間ごとの 戦闘数・全滅 (平均)・そのうち会心が出た全滅・1 戦の負け率・入った Lv・人数、ふたば〜こだまの全滅の合計、街に着いた Lv。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const core = (await import(`${resolve(here, '..')}/packages/core/src/index.js`)) as any;
const dir = process.env.WORLD_DIR;
if (!dir) throw new Error('WORLD_DIR (admin-data get の出力を置いたディレクトリ) が要る');
/** SHOPPATCH='{"197,699":{"theme":"water"}}' で店のデータを sim の中だけ書きかえる (sim-t2-road と同じ)。 */
const SHOPPATCH: Record<string, any> = JSON.parse(process.env.SHOPPATCH ?? '{}');
const rec = (n: string) => { try { const j = JSON.parse(readFileSync(`${dir}/${n}.json`, 'utf8')); const v = j.value ?? j.records?.[0]?.value ?? null;
  if (n === 'shops' && v) for (const sh of v.shops) if (SHOPPATCH[`${sh.x},${sh.y}`]) Object.assign(sh, SHOPPATCH[`${sh.x},${sh.y}`]);
  return v; } catch { return null; } };
await core.loadAdminWorld(async (n: string) => rec(n), (n: string, e: unknown) => console.error('ERR', n, String(e).slice(0, 160)));

const POSTS = Number(process.env.POSTS ?? 15), POSTXP = process.env.POSTXP !== '0', TRIALS = Number(process.env.TRIALS ?? 3), MODE = process.env.MODE ?? 'prep';
const PREPALLY = process.env.PREPALLY === '1', ROADREST = process.env.ROADREST === '1';
const JOBS: string[] = process.env.JOBS ? process.env.JOBS.split(',') : core.ARCHETYPES;
const ORDER = ['ふたば', 'ほむら', 'こだま', 'あぜみち', 'どんぐり'];
const TOWN_NAME: Record<string, string> = { ふたば: 'ふたばの村', ほむら: 'ほむらの街', こだま: 'こだまの杜', あぜみち: 'あぜみちの里', どんぐり: 'どんぐりの杜' };
const SHRINE = new Set(core.shrineTowns().map((s: any) => Object.keys(TOWN_NAME).find((k) => TOWN_NAME[k] === s.name)).filter(Boolean));
/** 中ボスの弱点のどうぐ (その街の店で買える)。 */
const WEAK_ITEM: Record<string, string> = { 'heat-shroom-lord': 'mizu-deppou', 'echo-bat-lord': 'hi-no-tama' };
type Step = { k: 'kill'; id: string; n: number; g?: 1; near?: 1 } | { k: 'stone'; el: string; n: number; g?: 1 } | { k: 'herb'; n: number; g?: 1 } | { k: 'talk'; g?: 1 } | { k: 'boss'; id: string } | { k: 'power'; p: number };
/** 本編と その街のギルドの依頼 (g: 1 = ギルドの依頼。報告で冒険者ランクを数える)。報酬のパワーは power。 */
const PLAN: Record<string, Step[]> = {
  ふたば: [{ k: 'kill', id: 'sky-slime', n: 3, near: 1 }, { k: 'power', p: 4 }, { k: 'stone', el: 'stone-water', n: 2, g: 1 }, { k: 'power', p: 5 }, { k: 'talk', g: 1 }, { k: 'power', p: 4 },
    { k: 'kill', id: 'suna-usagi', n: 3, g: 1 }, { k: 'power', p: 6 }, { k: 'herb', n: 3 }, { k: 'power', p: 3 }, { k: 'stone', el: 'stone-wind', n: 2 }, { k: 'power', p: 4 }, { k: 'stone', el: 'stone-earth', n: 2, g: 1 }, { k: 'power', p: 6 }, { k: 'herb', n: 1 }, { k: 'power', p: 5 }],
  ほむら: [{ k: 'kill', id: 'pale-shroom', n: 5 }, { k: 'power', p: 20 }, { k: 'kill', id: 'hinata-tokage', n: 3, g: 1 }, { k: 'power', p: 6 }, { k: 'stone', el: 'stone-water', n: 2 }, { k: 'power', p: 30 }, { k: 'boss', id: 'heat-shroom-lord' }, { k: 'power', p: 15 },
    { k: 'stone', el: 'stone-fire', n: 2, g: 1 }, { k: 'power', p: 6 }, { k: 'talk', g: 1 }, { k: 'power', p: 4 }, { k: 'kill', id: 'korokoro-mushi', n: 3, g: 1 }, { k: 'power', p: 6 }, { k: 'herb', n: 3, g: 1 }, { k: 'power', p: 6 }, { k: 'stone', el: 'stone-water', n: 1 }, { k: 'power', p: 10 }],
  こだま: [{ k: 'kill', id: 'cave-bat', n: 3 }, { k: 'power', p: 25 }, { k: 'kill', id: 'korokoro-mushi', n: 3, g: 1 }, { k: 'power', p: 6 }, { k: 'stone', el: 'stone-earth', n: 2, g: 1 }, { k: 'power', p: 6 }, { k: 'boss', id: 'echo-bat-lord' }, { k: 'power', p: 18 },
    { k: 'stone', el: 'stone-earth', n: 3 }, { k: 'power', p: 35 }, { k: 'stone', el: 'stone-wind', n: 2, g: 1 }, { k: 'power', p: 6 }, { k: 'herb', n: 3, g: 1 }, { k: 'power', p: 6 }, { k: 'herb', n: 1 }, { k: 'power', p: 10 }],
  あぜみち: [{ k: 'kill', id: 'cave-bat', n: 3, g: 1 }, { k: 'power', p: 6 }, { k: 'talk', g: 1 }, { k: 'power', p: 4 }],
  どんぐり: [],
};

// ─── 道 (最短の道を地方ごとに区切る) ───
const S = core.WORLD_SIZE as number, overlay = core.worldOverlay(), spawn = overlay.spawn;
const townOf = (k: string) => overlay.towns.find((t: any) => t.name === TOWN_NAME[k]);
const wrapDist = (a: number, b: number) => Math.min(Math.abs(a - b), S - Math.abs(a - b));
function legOf(a: any, b: any) {
  const prev = new Int32Array(S * S).fill(-2); const q = new Int32Array(S * S); let h = 0, t = 0;
  prev[a.y * S + a.x] = -1; q[t++] = a.y * S + a.x;
  while (h < t) { const p = q[h++]!, px = p % S, py = (p - px) / S;
    for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) { const x = (px + dx + S) % S, y = (py + dy + S) % S, k = y * S + x; if (prev[k] !== -2 || !core.isWalkableAt(x, y)) continue; prev[k] = p; q[t++] = k; } }
  const path: number[] = []; for (let k = b.y * S + b.x; k !== -1; k = prev[k]!) path.push(k); path.reverse();
  const segs: Array<{ region: number; tier: number; enc: number; near: boolean }> = [];
  for (const p of path) { const x = p % S, y = (p - x) / S; const rate = core.encounterRateFor(core.terrainAt(x, y)); const near = Math.max(wrapDist(x, spawn.x), wrapDist(y, spawn.y)) <= 8; const region = core.regionOf(x, y);
    const last = segs[segs.length - 1]; if (last && last.region === region && last.near === near) last.enc += rate; else segs.push({ region, tier: core.tierForRegion(region), enc: rate, near }); }
  return segs;
}
const LEGS = ORDER.slice(0, -1).map((k, i) => legOf(townOf(k), townOf(ORDER[i + 1]!)));

// ─── 1 戦 (edge の sealEncounter と同じ: 地方の相性・討伐の focus・早い帯・群れは仲間がいるときだけ) ───
const { startBattle, resolveTurn, resolveTurnMulti, autoBattleAction, skillMpCostOf, battleXpFor, partyMembers, splitBattleXp, SKILLS, BATTLE_TUNING } = core;
const isAoe = (k: string) => !!SKILLS[k]?.effects.some((e: any) => e.target === 'allEnemies' && (e.kind === 'damage' || e.kind === 'fixedDamage'));
interface Mate { id: string; archetype: string; level: number; gear?: any }
function fight(o: { job: string; lv: number; tier: number; region?: number; seed: number; mates: Mate[]; gear: any; herbs: number; carry: any; monsterId?: string; story?: boolean; focus?: string[]; group: boolean; items?: Record<string, number> }) {
  const members = partyMembers(o.mates.map((m) => ({ id: m.id, name: m.id, archetype: m.archetype, level: m.level, ...(m.gear ? { gear: m.gear } : {}) })), o.lv, { hp: o.carry.mates ?? {}, mp: o.carry.matesMp ?? {} });
  const forced = o.monsterId !== undefined;
  let s: any = startBattle(o.job, o.lv, 1, 'hero', o.tier, o.seed >>> 0, o.herbs, o.carry.hp !== undefined ? { hp: o.carry.hp, mp: o.carry.mp } : undefined, {
    tonics: 0, vitalsVariance: BATTLE_TUNING.monsterVitalsVariance, gear: o.gear, ...(o.items ? { battleItems: o.items } : {}),
    ...(o.region !== undefined && !forced ? { affinity: core.regionFavorAffinity(o.tier, o.region), focus: o.focus ?? [], band: core.bandForRegion(o.region) } : {}),
    ...(forced ? { monsterId: o.monsterId, extraEnemies: 0, ...(o.story ? { story: { canFlee: false } } : {}) } : o.group ? { group: { partySize: 1 + members.length } } : {}),
  });
  if (members.length) s = { ...s, allies: [s.player, ...members.map((m: any) => m.combatant)], enemies: s.enemies ?? [s.monster] };
  const multi = (s.enemies?.length ?? 1) > 1 || (s.allies?.length ?? 1) > 1;
  let crit = false;
  for (let i = 0; i < 80 && s.outcome === 'ongoing'; i++) {
    for (const e of s.lastEvents ?? []) if (e.actor === 'monster' && e.damage && String(e.text).includes('会心')) crit = true;
    // 中ボス: 止められる大技の前ぶれが出たら 弱点のどうぐを投げる (前ぶれは前のターンのおわりに出る)。
    const boss = (s.enemies ?? [s.monster])[0]; const def = core.MONSTERS_BY_ID[boss.monsterId ?? s.monsterId];
    const next = def?.patternSets ? core.upcomingStep(def, boss) : undefined; const weak = o.items && Object.keys(o.items).find((id) => (s.battleItems?.[id] ?? 0) > 0 && id === WEAK_ITEM[def?.id]);
    if (weak && next?.broken && boss.pattern?.told) { s = multi ? resolveTurnMulti(s, 'item', undefined, 0, 0, weak) : resolveTurn(s, 'item', undefined, 0, weak); continue; }
    if (!multi) { const a = autoBattleAction(s); s = resolveTurn(s, a.command, undefined, a.skillIndex); continue; }
    const living = (s.enemies ?? [s.monster]).filter((e: any) => e.hp > 0); const p = s.player;
    const aoe = s.playerSkills.findIndex((k: any) => isAoe(k.kind));
    if (living.length >= 2 && aoe >= 0 && p.mp >= skillMpCostOf(p) && !(s.herbs > 0 && p.hp < p.maxHp * 0.45)) { s = resolveTurnMulti(s, 'skill', undefined, aoe, 0); continue; }
    const tgt = living.reduce((a: any, b: any) => (b.hp < a.hp ? b : a));
    const view: any = { ...s, monster: tgt }; delete view.allies; delete view.enemies;
    let a = autoBattleAction(view);
    if (living.some((e: any) => e.charging) && a.command !== 'skill') a = { command: 'guard', skillIndex: 0 };
    const selfAim = a.command === 'herb' || a.command === 'tonic' || (a.command === 'skill' && core.skillTargetsOneAlly(s.playerSkills[a.skillIndex]?.kind ?? ''));
    s = resolveTurnMulti(s, a.command, undefined, a.skillIndex, selfAim ? 0 : living.indexOf(tgt));
  }
  const enemies = s.enemies ?? [s.monster];
  const killed = enemies.filter((e: any) => e.hp <= 0).map((e: any) => e.monsterId ?? s.monsterId);
  const matesMax: Record<string, number> = {}, mates: Record<string, number> = { ...o.carry.mates }, matesMp: Record<string, number> = { ...o.carry.matesMp };
  members.forEach((m: any, i: number) => { matesMax[m.id] = m.combatant.maxHp; mates[m.id] = s.allies![i + 1]!.hp; matesMp[m.id] = s.allies![i + 1]!.mp; });
  for (const m of o.mates) if (!(m.id in mates)) mates[m.id] = 0;
  const total = s.outcome === 'win' ? killed.reduce((n: number, id: string) => n + battleXpFor(id), 0) : 0;
  return { outcome: s.outcome as string, killed, xp: splitBattleXp(total, 1 + members.length), heads: 1 + members.length, maxHp: s.player.maxHp, herbsUsed: o.herbs - s.herbs, crit, matesMax,
    carry: { hp: s.player.hp, mp: s.player.mp, mates, matesMp } };
}

// ─── 旅 ───
const eqOf = (id: string) => core.EQUIPMENT.find((e: any) => e.id === id);
const score = (e: any) => (e.bonus.def ?? 0) * 3 + (e.bonus.maxHp ?? 0) + (e.bonus.atk ?? 0) * 2 + (e.bonus.int ?? 0) * 2 + (e.bonus.agi ?? 0) * 0.5;
function poisson(lam: number, r: () => number) { const L = Math.exp(-lam); let k = 0, p = 1; do { k++; p *= r(); } while (p > L); return k - 1; }

function journey(job: string, trial: number) {
  const r = core.createRng((trial * 104729 + job.length * 31 + job.charCodeAt(0) * 7 + 3) >>> 0);
  const st: any = { xp: 0, power: 50, day: 0, streak: 0, stones: {}, herbs: 0, gear: {}, gq: 0, wins: 0, rank: 1, mates: [], hp: undefined, mp: undefined, mhp: {}, mmp: {} };
  const lv = () => core.jobLevelFromXp(st.xp, job);
  const newDay = () => { st.day++; st.streak++; st.power += POSTS; if (POSTXP && POSTS > 0) st.xp += POSTS * core.XP_REWARDS.postMatch + core.XP_REWARDS.dailyBonus + Math.min(core.XP_REWARDS.streakBonusCap, st.streak * core.XP_REWARDS.streakBonusPerDay); };
  /** all = 負けて戻ったとき (倒れた仲間も起きる)。ふだんは倒れた仲間は倒れたまま (宿・街では起きない)。 */
  const heal = (all = false) => { st.hp = undefined; st.mp = undefined; st.mmp = {}; st.mhp = all ? {} : Object.fromEntries(Object.entries(st.mhp).filter(([, v]: any) => v <= 0)); };
  const seg: Record<string, any> = {}; let segKey = ''; let tier = 1, band = 1;
  const S1 = (k: string) => (seg[k] ??= { f: 0, loss: 0, critLoss: 0, rest: 0, lvIn: lv(), cap: Math.min(4, st.rank) });
  const mateDefs = (): Mate[] => st.mates.slice(0, Math.min(4, st.rank) - 1).map((m: any) => ({ id: m.id, archetype: m.archetype, level: core.jobLevelFromXp(m.xp, m.archetype), gear: m.gear }));
  // 値札は町のテーマの魔石 (属性の品は 3 分の 1 をその属性。shopPriceStones)。どの魔石でも払えるわけではない (D-T2HUB-001)。
  const canPay = (stock: any, e: { price: { materials: number }; element?: string }) => core.canPayStones(st.stones, core.shopPriceStones(stock, e.price, e.element));
  const pay = (stock: any, e: { price: { materials: number }; element?: string }) => { st.stones = core.payStones(st.stones, core.shopPriceStones(stock, e.price, e.element)); };
  const doFight = (t: number, region: number | undefined, o: { monsterId?: string; story?: boolean; focus?: string[]; near?: boolean; nearTown?: boolean; items?: Record<string, number> } = {}) => {
    while (st.power < 1) newDay();
    st.power -= 1; const sg = S1(segKey); sg.f++;
    const before = lv();
    const res = fight({ job, lv: before, tier: t, region, seed: (r() * 2 ** 32) >>> 0, mates: mateDefs(), gear: st.gear, herbs: st.herbs, carry: { hp: st.hp, mp: st.mp, mates: st.mhp, matesMp: st.mmp },
      ...(o.near ? { monsterId: 'sky-slime' } : {}), ...(o.monsterId ? { monsterId: o.monsterId, story: o.story } : {}), focus: o.focus, group: st.rank > 1 && !o.near && !o.monsterId, ...(o.items ? { items: o.items } : {}) });
    st.herbs -= res.herbsUsed;
    if (res.outcome !== 'win') {
      if (res.outcome === 'lose') { sg.loss++; if (res.crit) sg.critLoss++; const ks = Object.keys(st.stones).filter((k) => st.stones[k] > 0); if (ks.length) { const k = ks[Math.floor(r() * ks.length)]!; st.stones[k] = Math.max(0, st.stones[k] - 2); } heal(true); }
      return res;
    }
    st.wins++; st.xp += res.xp; for (const m of st.mates.slice(0, res.heads - 1)) m.xp += res.xp;
    for (const id of res.killed) for (const d of core.rollDrops(id, 10, (r() * 2 ** 32) >>> 0)) { if (d === 'herb') st.herbs++; else if (core.isStoneId(d)) st.stones[d] = (st.stones[d] ?? 0) + 1; }
    if (lv() > before) { heal(); st.mhp = Object.fromEntries(Object.entries(res.carry.mates).filter(([, v]: any) => v <= 0)); return res; }
    st.hp = res.carry.hp; st.mp = res.carry.mp; st.mhp = res.carry.mates; st.mmp = res.carry.matesMp;
    const herb = core.itemHealAmount('herb');
    while (st.hp < res.maxHp * 0.5 && st.herbs > 0) { st.hp = Math.min(res.maxHp, st.hp + herb); st.herbs--; }
    for (const id of Object.keys(res.matesMax)) while (st.mhp[id] > 0 && st.mhp[id] < res.matesMax[id]! * 0.5 && st.herbs > 0) { st.mhp[id] = Math.min(res.matesMax[id]!, st.mhp[id] + herb); st.herbs--; }
    if (o.nearTown && st.hp < res.maxHp * 0.4) { sg.rest++; heal(); } // 街のそばの用事なら、HP 4 割を切ったら街で休む (ただ)
    return res;
  };
  const shopPass = (name: string) => {
    if (MODE === 'unprep') return;
    const t = townOf(name); const stock = core.townShopStock(t, overlay.towns.indexOf(t), job);
    const buyFor = (who: any, archetype: string, slots: string[]) => {
      for (let pass = 0; pass < 6; pass++) {
        const cand = (stock.equipment as string[]).map(eqOf).filter((e: any) => e && slots.includes(e.slot) && (e.hands ?? 1) === 1 && core.canEquip(archetype, e) && e.price.power > 0)
          .filter((e: any) => { const c = who.gear[e.slot] && eqOf(who.gear[e.slot].id); return score(e) > (c ? score(c) : 0); })
          .filter((e: any) => st.power - e.price.power >= 6 && canPay(stock, e))
          .sort((a: any, b: any) => (score(b) - (who.gear[b.slot] ? score(eqOf(who.gear[b.slot].id)) : 0)) - (score(a) - (who.gear[a.slot] ? score(eqOf(who.gear[a.slot].id)) : 0)));
        const e = cand[0]; if (!e) break;
        st.power -= e.price.power; pay(stock, e); who.gear[e.slot] = { id: e.id, level: 0 };
      }
    };
    while (st.herbs < 4 && st.power >= 8) { st.herbs++; st.power -= 2; }
    buyFor(st, job, ['weapon', 'armor', 'head', 'feet', 'shield', 'charm']);
    if (PREPALLY) for (const m of st.mates.slice(0, Math.min(4, st.rank) - 1)) { m.gear ??= {}; buyFor(m, m.archetype, ['weapon', 'armor']); }
    while (st.herbs < 8 && st.power >= 8) { st.herbs++; st.power -= 2; }
  };
  const hire = () => {
    while (st.mates.length < Math.min(4, st.rank) - 1) {
      // その日のギルドの 3 人から、主人公の Lv で ただで入れられる人 (Lv ≤ 主人公) をえらぶ。職は くじ。
      const base = core.recruitTierLevel(tier, band); let level = 0; // 街の帯で変わる (D-T2ENTRY-001)
      for (let c = 0; c < 3; c++) { const l = base + Math.floor(r() * 3); if (l <= lv()) level = Math.max(level, l); }
      if (!level) level = Math.min(base, lv());
      const a = core.ARCHETYPES[Math.floor(r() * core.ARCHETYPES.length)];
      // ギルドの貸し出し (D-T2HUB-001): 帯 3 の tier1 と tier2 のギルドは ギルドの段の 武器と胴 を貸す。HIREGEAR=0 で前のまま。
      const lent = process.env.HIREGEAR === '0' ? {} : core.guildIssuedGear(a, core.guildIssueGrade(curTown));
      st.mates.push({ id: `m${st.mates.length}`, archetype: a, xp: core.xpForAllyLevel(a, Math.max(1, level)), gear: Object.keys(lent).length ? lent : undefined });
    }
  };
  const report = (g?: 1) => {
    if (!g) return; st.gq++;
    let rank = 1; for (const d of core.ADVENTURER_RANKS) if (st.gq >= d.guildQuests && st.wins >= d.battleWins) rank = d.rank;
    if (rank > st.rank) { st.rank = rank; hire(); }
  };
  let curTown: any = undefined;
  const enterTown = (name: string, back = false) => { curTown = townOf(name); tier = core.tierForRegion(townOf(name).region); band = core.bandForRegion(townOf(name).region); heal(back); if (!back) newDay(); shopPass(name); };
  const arrive: Record<string, any> = {};
  enterTown('ふたば');
  for (let i = 0; i < ORDER.length; i++) {
    const name = ORDER[i]!; const town = townOf(name); const T = { tier: core.tierForRegion(town.region), region: town.region };
    segKey = `ch${i + 1} ${name}`; S1(segKey);
    arrive[name] = { lv: lv(), cap: Math.min(4, st.rank), day: st.day };
    for (const s of PLAN[name]!) {
      if (s.k === 'power') { st.power += s.p; continue; }
      if (s.k === 'talk') { report(s.g); continue; }
      if (s.k === 'kill') { let k = 0; for (let g = 0; g < 60 && k < s.n; g++) { const x = s.near ? doFight(1, undefined, { near: true, nearTown: true }) : doFight(T.tier, T.region, { focus: [s.id], nearTown: true }); if (x.outcome === 'win') k += x.killed.filter((id: string) => id === s.id).length; if (x.outcome === 'lose') enterTown(name, true); } report(s.g); continue; }
      if (s.k === 'stone') { for (let g = 0; g < 60 && (st.stones[s.el] ?? 0) < s.n; g++) { if (doFight(T.tier, T.region, { nearTown: true }).outcome === 'lose') enterTown(name, true); } st.stones[s.el] = Math.max(0, (st.stones[s.el] ?? 0) - s.n); report(s.g); continue; }
      if (s.k === 'herb') { if (MODE !== 'unprep') while (st.herbs < s.n + 2 && st.power >= 2) { st.herbs++; st.power -= 2; } for (let g = 0; g < 60 && st.herbs < s.n; g++) { if (doFight(T.tier, T.region, { nearTown: true }).outcome === 'lose') enterTown(name, true); } st.herbs = Math.max(0, st.herbs - s.n); report(s.g); continue; }
      if (s.k === 'boss') {
        const key = segKey; segKey = `boss ${s.id}`; S1(segKey);
        for (let tries = 0; tries < 8; tries++) {
          heal(); const items: Record<string, number> = {}; const weak = WEAK_ITEM[s.id];
          const t = townOf(name); const stock = core.townShopStock(t, overlay.towns.indexOf(t), job); const w = weak && { price: core.ITEMS[weak]!.price! };
          if (MODE === 'prep' && w) for (let b = 0; b < 3 && st.power >= 5 && canPay(stock, w); b++) { st.power -= w.price.power; pay(stock, w); items[weak] = (items[weak] ?? 0) + 1; }
          if (doFight(1, undefined, { monsterId: s.id, story: true, items }).outcome === 'win') break; enterTown(name, true);
        }
        segKey = key;
      }
    }
    if (SHRINE.has(name)) st.mhp = {}; // ほこらで起こす (おそなえは省く)
    heal(); shopPass(name);
    const leg = LEGS[i]; if (!leg) break;
    const next = ORDER[i + 1]!; segKey = `road ${name}→${next}`; const sg = S1(segKey);
    for (let attempt = 0; attempt < 12; attempt++) {
      let lost = false, back = false;
      for (const sgm of leg) {
        const n = poisson(sgm.enc, r);
        for (let k = 0; k < n && !lost && !back; k++) { const x = sgm.near ? doFight(1, undefined, { near: true }) : doFight(sgm.tier, sgm.region); if (x.outcome === 'lose') lost = true;
          else if (ROADREST && st.herbs === 0 && st.hp !== undefined && st.hp < x.maxHp * 0.35) back = true; }
        if (lost || back) break;
      }
      if (back) { sg.rest++; enterTown(name, true); continue; }
      if (!lost) break; enterTown(name, true);
    }
    enterTown(next);
  }
  return { seg, arrive };
}

const runs: any[] = []; for (const job of JOBS) for (let t = 0; t < TRIALS; t++) runs.push(journey(job, t));
const med = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]!;
console.log(`MODE=${MODE} PREPALLY=${PREPALLY} ROADREST=${ROADREST} POSTS=${POSTS} POSTXP=${POSTXP} runs=${runs.length}`);
console.log('区間 | 戦闘 | 全滅 (平均) | そのうち会心あり | 休み | 1 戦の負け率 | 入った Lv | 人数');
const keys = [...new Set(runs.flatMap((x) => Object.keys(x.seg)))];
for (const k of keys) {
  const v = runs.map((x) => x.seg[k]).filter(Boolean); const avg = (f: (x: any) => number) => v.reduce((a, b) => a + f(b), 0) / v.length;
  console.log(`${k} | ${avg((x) => x.f).toFixed(1)} | ${avg((x) => x.loss).toFixed(2)} | ${avg((x) => x.critLoss).toFixed(2)} | ${avg((x) => x.rest).toFixed(1)} | ${(100 * avg((x) => x.loss) / Math.max(1e-9, avg((x) => x.f))).toFixed(1)}% | ${med(v.map((x) => x.lvIn))} | ${med(v.map((x) => x.cap))}`);
}
const early = runs.map((x) => keys.filter((k) => !k.includes('あぜみち') && !k.includes('どんぐり')).reduce((a, k) => a + (x.seg[k]?.loss ?? 0), 0));
console.log(`ふたば〜こだま (街・道・中ボス) の全滅: 平均 ${(early.reduce((a, b) => a + b, 0) / runs.length).toFixed(2)} 中央値 ${med(early)}`);
for (const t of ORDER) { const v = runs.map((x) => x.arrive[t]).filter(Boolean); if (v.length) console.log(`着 ${t}: Lv ${med(v.map((x) => x.lv))} 人数 ${med(v.map((x) => x.cap))} 日 ${med(v.map((x) => x.day))}`); }
