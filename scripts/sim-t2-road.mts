/**
 * **tier2 の入口の道を 越えられるか** の sim (D-T2ENTRY-001)。あぜみち → どんぐり の道を、本物の歩き方で何度も歩く。
 *
 * sim-early-journey の道の数字は「1 戦の負け率」で、道を越えられるかは測っていなかった (1 戦 81% でも 25 戦つづけて勝つのは 0.5%)。
 * ここでは 1 回の「越える」までの 全滅の数と パワーを数える:
 * - 道: 街から街への最短の道を地方ごとに区切り、地形の遭遇率の合計 (期待値) をポアソンで引く (sim-early-journey と同じ)。
 *   ROUTE=towns なら むぎばたけ・きつつき を通る (街のマスで全快・負けたら最後に入った街へ戻る = edge の lastTown)。
 * - 1 戦: edge の sealEncounter と同じ (地方の相性・帯・群れは戦闘に出る人数で)。主人公は sim-party と同じ手 (全体技 → 弱い敵)、
 *   仲間は core の allyAutoAction。倒れた仲間がいれば 起こすどうぐ、HP の低い人には 回復のどうぐ。
 * - にげる (FLEE=1): 群れ (2 体以上)・回復役・はめつのうた の敵からは はじめのターンから にげる (本物の式・回り込まれると敵だけ動く)。
 *   逃げきれたら 0P。FLEE=0 は全部たたかう。FLEEHEAL=0 なら 1 体の回復役とは たたかう。
 * - 戦いのあいだ: HP・MP・倒れた仲間は持ちこす。回復役の仲間は とくぎで回復、のこりは やくそう (1 個 10) で HEALTO (既定 8 割) まで。
 *   回復役の MP が 3 割を切ったら そらのしずく。
 * - 全滅: 出た街へ戻る (全員 全快・倒れた仲間も起きる)。やくそう・しずくを買いなおして はじめから (MAXTRY 回まで)。
 *   ROADREST: 道の前半で やくそうが尽き HP 半分を切ったら引きかえす。CAREFUL=1: 道の前半で仲間が倒れたら引きかえす。
 *   引きかえしても 倒れた仲間は ほこら (SHRINES=あぜみちの里,…) の街でしか起きない (うしろの ほこらへ戻って 8P)。
 * - パワー: 1 戦 1P (勝っても負けても)・にげきれば 0・やくそう 2P・しずく 3P・ひだまりのしずく 9P・ほこら 8P。
 *
 * パーティ (CFG):
 *   nat  = ふつうに着く 3 人 (主人公 Lv HERO、仲間は あぜみちのギルドの候補の Lv = recruitTierLevel(tier, 帯) + 0〜2 + ★、前衛と回復役をえらぶ)。
 *          装備は あぜみちの店の 2 段目 (主人公の職の 1 式と、店の品から仲間が着られる物)。
 *   t1   = 同じ 3 人で 1 段目の装備 (壁の手前で 2 段目を買わない)。
 *   play = 通しプレイ (D-DEVPLAY-001) の後半: 戦士 Lv20・守護者 Lv9・魔法使い Lv4、2 段目 4 部位。sim の検算用。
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

/** T2SCALE='{"stat":0.8,"hp":3}' で tier2 の道の敵の倍率を sim の中だけ書きかえる。 */
if (process.env.T2SCALE) (core.BATTLE_TUNING.monsterTierScale as any)[2] = JSON.parse(process.env.T2SCALE);
const { startBattle, resolveTurnMulti, autoBattleAction, skillMpCostOf, partyMembers, SKILLS, BATTLE_TUNING } = core;
const TRIALS = Number(process.env.TRIALS ?? 200), HERBS = Number(process.env.HERBS ?? 40), TONICS = Number(process.env.TONICS ?? 6), FLEE = process.env.FLEE !== '0';
const HEALTO = Number(process.env.HEALTO ?? 0.8), SHRINES = new Set((process.env.SHRINES ?? '').split(',').filter(Boolean)), ROADREST = process.env.ROADREST !== '0', MAXTRY = Number(process.env.MAXTRY ?? 20);
const CFGS = (process.env.CFG ?? 'nat,t1').split(',');
const HERO = Number(process.env.HERO ?? 14);
const MATES = (process.env.MATES ?? '0,0').split(',').map(Number);

// ─── 道 ───
const S = core.WORLD_SIZE as number, overlay = core.worldOverlay();
const townBy = (name: string) => overlay.towns.find((t: any) => t.name === name);
const FROM = townBy('あぜみちの里'), TO = townBy('どんぐりの杜');
function legOf(a: any, b: any) {
  const prev = new Int32Array(S * S).fill(-2); const q = new Int32Array(S * S); let h = 0, t = 0;
  prev[a.y * S + a.x] = -1; q[t++] = a.y * S + a.x;
  while (h < t) { const p = q[h++]!, px = p % S, py = (p - px) / S;
    for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) { const x = (px + dx + S) % S, y = (py + dy + S) % S, k = y * S + x; if (prev[k] !== -2 || !core.isWalkableAt(x, y)) continue; prev[k] = p; q[t++] = k; } }
  const path: number[] = []; for (let k = b.y * S + b.x; k !== -1; k = prev[k]!) path.push(k); path.reverse();
  const segs: Array<{ region: number; tier: number; enc: number }> = [];
  for (const p of path) { const x = p % S, y = (p - x) / S; const region = core.regionOf(x, y); const rate = core.encounterRateFor(core.terrainAt(x, y));
    const last = segs[segs.length - 1]; if (last && last.region === region) last.enc += rate; else segs.push({ region, tier: core.tierForRegion(region), enc: rate }); }
  return { steps: path.length - 1, segs };
}
/** ROUTE=towns: むぎばたけ・きつつき を通る (街のマスで全快し、負けたら最後に入った街へ戻る = edge の lastTown)。既定は まっすぐ。 */
const ROUTE = (process.env.ROUTE === 'towns' ? ['あぜみちの里', 'むぎばたけの里', 'きつつきの杜', 'どんぐりの杜'] : ['あぜみちの里', 'どんぐりの杜']).map(townBy);
const LEGS = ROUTE.slice(0, -1).map((t, i) => legOf(t, ROUTE[i + 1]));
const LEG = { steps: LEGS.reduce((a, l) => a + l.steps, 0), segs: LEGS.flatMap((l) => l.segs) };

// ─── パーティ ───
interface Party { label: string; job: string; lv: number; gear: any; mates: Array<{ id: string; archetype: string; level: number; gear: any }>; flee: boolean }
const eq = (id: string) => core.EQUIPMENT.find((e: any) => e.id === id);
const score = (e: any) => (e.bonus.def ?? 0) * 3 + (e.bonus.maxHp ?? 0) + (e.bonus.atk ?? 0) * 2 + (e.bonus.int ?? 0) * 2 + (e.bonus.agi ?? 0) * 0.5;
function gearFrom(job: string, ids: readonly string[]): any {
  const ok = ids.map(eq).filter((e: any) => e && !e.casinoOnly && (e.hands ?? 1) === 1 && core.canEquip(job, e));
  const out: any = {};
  for (const slot of ['weapon', 'shield', 'head', 'armor', 'feet', 'charm']) { const e = ok.filter((x: any) => x.slot === slot).sort((a: any, b: any) => score(b) - score(a))[0]; if (e) out[slot] = { id: e.id, level: 0 }; }
  return out;
}
/** 1 段目の店の品 (ふたば〜こだま で買える、属性なし・職の専用品なし)。 */
const G1 = core.EQUIPMENT.filter((e: any) => e.grade === 1 && e.price?.power > 0 && !e.element && !e.jobOnly).map((e: any) => e.id);
function partyOf(cfg: string, r: () => number): Party {
  const pick = () => core.ARCHETYPES[Math.floor(r() * core.ARCHETYPES.length)] as string;
  if (cfg === 'play') {
    const g = { weapon: { id: 'wp-warrior-mid', level: 4 }, armor: { id: 'ar-iron', level: 3 }, shield: { id: 'wp-iron-shield', level: 3 }, charm: { id: 'ch-def-g2', level: 4 } };
    return { label: cfg, job: 'warrior', lv: 20, gear: g, flee: true, mates: [
      { id: 'm0', archetype: 'guardian', level: 9, gear: { armor: { id: 'ar-iron', level: 3 } } },
      { id: 'm1', archetype: 'mage', level: 4, gear: { armor: { id: 'ar-scholar', level: 2 }, weapon: { id: 'wp-staff-g2', level: 1 } } }] };
  }
  const job = pick();
  const stock = core.townShopStock(FROM, overlay.towns.indexOf(FROM), job).equipment as string[];
  const ids = cfg === 't1' ? G1 : [...G1, ...stock];
  // 仲間の Lv は あぜみちのギルドの候補と同じ引き方 (recruitTierLevel(tier, 帯) + 0〜2 + ★の上乗せ)。MATES=8,5 なら その Lv に固定。HIRE=n で土台だけ上書き。
  const base = process.env.HIRE ? Number(process.env.HIRE) : core.recruitTierLevel(core.tierForRegion(FROM.region), core.bandForRegion(FROM.region));
  const hire = () => base + Math.floor(r() * 3) + (() => { const x = r(); return x < 0.7 ? 0 : x < 0.95 ? 1 : 2; })();
  // 用意した人は ギルドの 3 人から役割で選ぶ (1 人目は前衛、2 人目は回復役。いなければ 1 人目の候補)。PICK=0 は くじ のまま。
  const role = core.RECRUIT_ROLE as Record<string, string>;
  const choose = (want: string) => { const three = [pick(), pick(), pick()]; return process.env.PICK === '0' ? three[0]! : three.find((a) => role[a] === want) ?? three[0]!; };
  const mates = MATES.map((lv, i) => { const level = process.env.MATES ? lv : hire(); const a = choose(i === 0 ? 'front' : 'healer'); return { id: `m${i}`, archetype: a, level, gear: gearFrom(a, ids) }; });
  return { label: cfg, job, lv: HERO, gear: gearFrom(job, ids), mates, flee: FLEE };
}

// ─── 1 戦 ───
const isAoe = (k: string) => !!SKILLS[k]?.effects.some((e: any) => e.target === 'allEnemies' && (e.kind === 'damage' || e.kind === 'fixedDamage'));
const abilitiesOf = (id: string) => { const d = core.MONSTERS_BY_ID[id]; return d?.abilities ?? (d?.ability ? [d.ability] : []); };
/** にげたい戦い: 群れ、回復役、または 主人公より速い敵 (逃げにくい = 長引く前に)。 */
/** にげたい戦い: 群れ、または はめつのうた の敵。回復役 (1 体でも) からも にげる。FLEEHEAL=0 なら回復役とは たたかう。 */
const wantsFlee = (s: any) => { const es = (s.enemies ?? [s.monster]).filter((e: any) => e.hp > 0); return es.length >= 2 || es.some((e: any) => (process.env.FLEEHEAL !== '0' && abilitiesOf(e.monsterId ?? s.monsterId).includes('healer')) || (core.MONSTERS_BY_ID[e.monsterId]?.debuffs ?? []).some((d: any) => d.status === 'doomMark')); };
interface Carry { hp?: number; mp?: number; mates: Record<string, number>; matesMp: Record<string, number> }
function fight(p: Party, region: number, seed: number, carry: Carry, herbs: number, items: Record<string, number>, flee: boolean, tonics = 0) {
  const tier = core.tierForRegion(region);
  const members = partyMembers(p.mates.map((m) => ({ id: m.id, name: m.id, archetype: m.archetype, level: m.level, gear: m.gear })), p.lv, { hp: carry.mates, mp: carry.matesMp });
  let s: any = startBattle(p.job, p.lv, 1, 'hero', tier, seed >>> 0, herbs, carry.hp !== undefined ? { hp: carry.hp, mp: carry.mp } : undefined, {
    tonics, vitalsVariance: BATTLE_TUNING.monsterVitalsVariance, gear: p.gear, battleItems: { ...items },
    affinity: core.regionFavorAffinity(tier, region), focus: [], band: core.bandForRegion(region), group: { partySize: 1 + members.length },
  });
  s = { ...s, allies: [s.player, ...members.map((m: any) => m.combatant)], enemies: s.enemies ?? [s.monster] };
  const first = (s.enemies as any[]).map((e) => e.monsterId ?? s.monsterId).sort().join('+');
  const tryFlee = flee && wantsFlee(s);
  let fleeFails = 0, turns = 0;
  for (let i = 0; i < 80 && s.outcome === 'ongoing'; i++) {
    turns++;
    const living = s.enemies.filter((e: any) => e.hp > 0); const hero = s.player;
    if (tryFlee && hero.hp > 0) { const before = s; s = resolveTurnMulti(s, 'flee', undefined, 0, 0); if (s.outcome === 'ongoing' || s.outcome === 'lose') fleeFails++; void before; continue; }
    const its = Object.entries(s.battleItems ?? {}).filter(([, n]: any) => n > 0).map(([id]) => id);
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
  return { outcome: s.outcome as string, group: first, fleeFails, turns, herbsLeft: s.herbs, tonicsLeft: s.tonics, itemsLeft: { ...(s.battleItems ?? {}) }, maxHp: s.player.maxHp, matesMax,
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
    const heals = core.skillsForJob(m.archetype, m.level).map((k: any) => k.kind).filter((k: string) => core.isPureHealSkill(k));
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
interface Crossing { wipes: number; returns: number; power: number; fights: number; fled: number; crossed: boolean; groups: Record<string, [number, number, number, number]> }
function cross(p: Party, r: () => number): Crossing {
  const out: Crossing = { wipes: 0, returns: 0, power: 0, fights: 0, fled: 0, crossed: false, groups: {} };
  let leg = 0; // いまいる街 = LEGS[leg] の出発点 (負けたらここへ戻る)
  let down: string[] = []; // 街へ引きかえしたとき倒れたままの仲間 (全滅なら全員起きる。ほこらの街なら起こす)
  for (let attempt = 0; attempt < MAXTRY && !out.crossed; attempt++) {
    // 倒れた仲間がいれば、いちばん近い うしろの ほこら の街まで戻って起こす (戻り道は tier1 か、いま来た道。戦いは数えない)。
    if (down.length) { for (let j = leg; j >= 0; j--) if (SHRINES.has(ROUTE[j].name)) { leg = j; down = []; out.power += 8; break; } }
    let c: Carry = { mates: Object.fromEntries(down.map((id) => [id, 0])), matesMp: {} }; down = []; let herbs = HERBS, tonics = TONICS; out.power += 2 * HERBS + 3 * TONICS; // 街を出るたびに やくそう・しずくを買いなおす
    let items: Record<string, number> = { 'hidamari-shizuku': 2 }; out.power += 18;
    let end: 'ok' | 'wipe' | 'back' = 'ok';
    for (; leg < LEGS.length && end === 'ok'; ) {
      const L = LEGS[leg]!; const total = L.segs.reduce((a, g) => a + g.enc, 0); let done = 0;
      for (const g of L.segs) {
        const n = poisson(g.enc, r);
        for (let k = 0; k < n && end === 'ok'; k++) {
          const f = fight(p, g.region, (r() * 2 ** 32) >>> 0, c, herbs, items, p.flee, tonics); tonics = f.tonicsLeft;
          if (process.env.TRACE && attempt === 0) console.log(`   r${g.region} ${f.group} ${f.outcome} 回り込まれ ${f.fleeFails} ${f.turns}t HP ${f.carry.hp}/${f.maxHp} 仲間 ${p.mates.map((m) => `${f.carry.mates[m.id]}/${f.matesMax[m.id] ?? '-'}`).join(' ')} やくそう ${f.herbsLeft}`);
          const st = (out.groups[g.tier >= 2 ? f.group : 't1'] ??= [0, 0, 0, 0]); st[0]++;
          if (f.outcome === 'fled') { out.fled++; st[2]++; c = f.carry; items = f.itemsLeft; herbs = fieldHeal(p, c, f.maxHp, f.herbsLeft); tonics = fieldTonic(p, c, tonics); continue; }
          out.fights++; out.power += 1; herbs = f.herbsLeft; items = f.itemsLeft;
          if (f.outcome === 'lose') { out.wipes++; st[3]++; end = 'wipe'; break; }
          if (f.outcome === 'win') st[1]++;
          c = f.carry; if (process.env.DIAG_REVIVE) for (const m of p.mates) if (!(c.mates[m.id]! > 0)) delete c.mates[m.id]; // 診断用: 倒れた仲間を毎戦 起こす
          herbs = fieldHeal(p, c, f.maxHp, herbs); tonics = fieldTonic(p, c, tonics);
          // 道の半分より前で やくそうが尽き HP が 半分を切ったら引きかえす (後半なら先の街のほうが近い)。
          if (ROADREST && herbs === 0 && c.hp! < f.maxHp * 0.5 && done < total / 2) end = 'back';
          // CAREFUL=1: 道の前半で 仲間が倒れたら、街へ引きかえす (先へ進むより近い。倒れた仲間は ほこらでしか起きないが、生きている人は全快)。
          if (process.env.CAREFUL && end === 'ok' && p.mates.some((m) => !(c.mates[m.id]! > 0)) && done < total / 2) end = 'back';
        }
        done += g.enc;
        if (end !== 'ok') break;
      }
      if (end === 'ok') { leg++; c = { mates: Object.fromEntries(Object.entries(c.mates).filter(([, v]) => v <= 0)), matesMp: {} }; } // 街のマス: 生きている人は全快、倒れた仲間は倒れたまま
    }
    if (end === 'back') { out.returns++; down = p.mates.filter((m) => !(c.mates[m.id]! > 0)).map((m) => m.id); }
    if (end === 'ok') out.crossed = true;
  }
  return out;
}
/** 入口 (REGION_ONLY) の 1 戦の勝率。全快から・やくそう 5・ひだまりのしずく 2、にげない。 */
function entryWin(p: Party, r: () => number, region: number, n: number) {
  let w = 0, k = 0; for (let i = 0; i < n; i++) { const f = fight(p, region, (r() * 2 ** 32) >>> 0, { mates: {}, matesMp: {} }, 5, { 'hidamari-shizuku': 2 }, false); if (f.outcome === 'win') w++; if (f.outcome === 'win' || f.outcome === 'lose') k++; }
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
  const r = core.createRng(cfg.length * 7919 + 17);
  const runs: Crossing[] = []; let ew = 0, ek = 0; const groups: Record<string, number[]> = {};
  for (let t = 0; t < TRIALS; t++) { const p = partyOf(cfg, r); const x = cross(p, r); runs.push(x); const e = entryWin(p, r, REG, 4); ew += e.w; ek += e.k;
    for (const [g, v] of Object.entries(x.groups)) { const a = (groups[g] ??= [0, 0, 0, 0]); v.forEach((n, i) => (a[i]! += n)); } }
  const avg = (f: (x: Crossing) => number) => runs.reduce((a, x) => a + f(x), 0) / runs.length;
  const pct = (v: number[], q: number) => [...v].sort((a, b) => a - b)[Math.floor(v.length * q)]!;
  console.log(`${cfg}: 全滅/越え ${avg((x) => x.wipes).toFixed(2)} (中央 ${pct(runs.map((x) => x.wipes), 0.5)}, 9割 ${pct(runs.map((x) => x.wipes), 0.9)}) 戻り ${avg((x) => x.returns).toFixed(2)} | P/越え ${avg((x) => x.power).toFixed(0)} (戦い ${avg((x) => x.fights).toFixed(1)}・にげた ${avg((x) => x.fled).toFixed(1)}) | 越えられない ${(100 * runs.filter((x) => !x.crossed).length / runs.length).toFixed(1)}% | 入口 r${REG} の 1 戦 ${(100 * ew / Math.max(1, ek)).toFixed(1)}% | tier2 の遭遇あたり全滅 ${(100 * Object.entries(groups).filter(([g]) => g !== 't1').reduce((a, [, v]) => a + v[3]!, 0) / Math.max(1, Object.entries(groups).filter(([g]) => g !== 't1').reduce((a, [, v]) => a + v[0]!, 0))).toFixed(1)}%`);
  if (process.env.SHOW_GROUPS) for (const [g, [n, w, f, l]] of Object.entries(groups).sort((a, b) => b[1][0]! - a[1][0]!).slice(0, 16)) console.log(`   ${g}: ${n} 勝 ${w} 逃 ${f} 全滅 ${l} (${(100 * l / n).toFixed(1)}%)`);
}
