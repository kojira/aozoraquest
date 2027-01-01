/**
 * 節目 (D-BOOKMARK-001) の進み具合を、管理データの条件をたどって作る。話の中身は持たない。
 *
 * 目的 (ある依頼を受けられる・ある戦闘を始められる) から逆に要るものを調べ、要るものだけを条件がそろった順に
 * 済ませる。できるかどうかの判定は core の関数で行う。通れるかは門の鍵だけを見て、フィールドの地形は見ない。
 */
import {
  allGates, allInteriors, allNpcs, fieldMonsters, flagsAfterStoryBattle, gameQuestById, gameQuests, gateAt, gateOpen, interiorById, interiorExitFor,
  isWalkableAt, ITEMS, itemsSatisfied, mainStorySteps, npcAltLineFor, npcGone, pendingScenario, placedItemOpen, placedItems, placedRewards, scenarioEvents,
  storyBattleById, storyBattleOpen, storyBattles, townAt, walkableIn, WORLD_MAP_ID, WORLD_SIZE, type GameQuestDef, type Gate, type ItemRequirement, type NpcDef, type PlacedItemDef, type StoryBattleDef,
} from '../packages/core/src/index.js';

export interface Walk { flags: string[]; questsDone: string[]; items: Record<string, number>; openedSpots: string[]; log: string[] }
export type Target = { quest: string } | { battle: string };
export interface Place { mapId: string; x: number; y: number }

const copy = (w: Walk): Walk => ({ flags: [...w.flags], questsDone: [...w.questsDone], items: { ...w.items }, openedSpots: [...w.openedSpots], log: [...w.log] });
const mapOf = (p: { mapId?: string }): string => p.mapId ?? WORLD_MAP_ID;

/** 条件がそろったイベントを起こす。 */
export function settle(w: Walk, jobXpLevels: Record<string, number> = {}): Walk {
  const { fired, flags } = pendingScenario({ flags: w.flags, questsDone: w.questsDone, jobXpLevels, materials: w.items });
  return fired.length ? { ...w, flags, log: [...w.log, ...fired.map((e) => `event ${e.id}`)] } : w;
}
export const startWalk = (): Walk => settle({ flags: [], questsDone: [], items: {}, openedSpots: [], log: [] });

const add = (w: Walk, id: string, n: number): void => { w.items[id] = (w.items[id] ?? 0) + n; };
/** 外から着ける map。門と、map の外への出口をたどる。 */
function reachable(w: Walk): Set<string> {
  const seen = new Set<string>([WORLD_MAP_ID]);
  for (let grew = true; grew;) {
    grew = false;
    const visit = (id: string) => { if (!seen.has(id)) { seen.add(id); grew = true; } };
    for (const g of allGates()) if (seen.has(g.from.mapId) && gateOpen(g, w.flags, w.items)) visit(g.to.mapId);
    for (const m of allInteriors()) if (seen.has(m.id) && m.exitTo) visit(m.exitTo.mapId);
  }
  return seen;
}

export class Walker {
  private readonly busy = new Set<string>();
  private readonly main = new Set(mainStorySteps().map((s) => s.quest.id));

  /** 本編を順に済ませて、目的を始められる状態。始められなければ null。 */
  reach(start: Walk, target: Target): Walk | null {
    let w: Walk | null = start;
    for (const id of this.main) {
      if (!w || ('quest' in target && id === target.quest)) break;
      w = this.quest(w, id);
    }
    return w && this.reachFrom(w, target);
  }
  private reachFrom(start: Walk, target: Target): Walk | null {
    if ('quest' in target) { const q = gameQuestById(target.quest); return q ? this.openQuest(start, q) : null; }
    const b = storyBattleById(target.battle);
    return b ? this.openBattle(start, b) : null;
  }

  private guard(key: string, work: () => Walk | null): Walk | null {
    if (this.busy.has(key)) return null; // 輪になった条件
    this.busy.add(key);
    try { return work(); } finally { this.busy.delete(key); }
  }
  private all<T>(w: Walk | null, list: readonly T[] | undefined, step: (w: Walk, v: T) => Walk | null): Walk | null {
    for (const v of list ?? []) { if (!w) return null; w = step(w, v); }
    return w;
  }
  private needs(w: Walk | null, flags: readonly string[] | undefined, items?: readonly ItemRequirement[]): Walk | null {
    return this.all(this.all(w, flags, (s, f) => this.flag(s, f)), items, (s, r) => this.item(s, r.itemId, r.count ?? 1));
  }
  private first(tries: Array<() => Walk | null>): Walk | null {
    for (const t of tries) { const r = t(); if (r) return r; }
    return null;
  }

  private goTo(w: Walk, mapId: string): Walk | null {
    if (reachable(w).has(mapId)) return w;
    return this.guard(`m:${mapId}`, () => this.first(allGates().filter((g) => g.to.mapId === mapId).map((g: Gate) => () => {
      const at = this.goTo(w, g.from.mapId);
      const open = at && this.needs(at, g.requireFlags, g.requireItems);
      return open && reachable(open).has(mapId) ? open : null;
    })));
  }

  private flag(w: Walk, flag: string): Walk | null {
    if (w.flags.includes(flag)) return w;
    return this.guard(`f:${flag}`, () => this.first([
      ...scenarioEvents().filter((e) => e.setFlags.includes(flag)).map((e) => () => {
        const r = this.all(w, e.when, (s, c) => c.kind === 'questDone' ? this.quest(s, c.questId) : c.kind === 'flag' ? this.flag(s, c.flag)
          : c.kind === 'itemCount' ? this.item(s, c.itemId, c.count) : c.kind === 'notFlag' ? (s.flags.includes(c.flag) ? null : s) : null);
        const done = r && settle(r);
        return done?.flags.includes(flag) ? done : null;
      }),
      // 台本負けは負ける。ほかの戦いは勝つ。
      ...this.battlesSetting(flag).map((b) => () => { const r = this.openBattle(w, b); return r && (r.flags.includes(flag) ? r : this.fight(r, b)); }),
      ...placedItems().filter((p) => p.flag === flag).map((p) => () => this.take(w, p)),
    ]));
  }
  private battlesSetting(flag: string): StoryBattleDef[] {
    const ids = new Set([...allNpcs().flatMap((n) => (n.altLines ?? []).map((a) => a.battle)), ...gameQuests().map((q) => q.startBattle), ...fieldMonsters().map((m) => m.battleId)]);
    return [...ids].map((id) => (id ? storyBattleById(id) : undefined)).filter((b): b is StoryBattleDef => !!b && (b.scripted ? b.loseFlag : b.winFlag) === flag);
  }

  private item(w: Walk, id: string, n: number): Walk | null {
    if ((w.items[id] ?? 0) >= n) return w;
    // だいじなもの以外は、敵が落とすか店で買える。後の町の依頼まで先に済ませないよう、集めたことにする。
    if (!ITEMS[id]?.key) {
      const next = copy(w);
      add(next, id, n - (next.items[id] ?? 0));
      next.log.push(`gather ${id} x${n}`);
      return settle(next);
    }
    const quests = gameQuests().filter((q) => q.reward?.itemId === id).sort((a, b) => Number(this.main.has(b.id)) - Number(this.main.has(a.id)));
    const spots = placedItems().filter((p) => placedRewards(p).some((r) => 'item' in r && r.item === id));
    return this.guard(`i:${id}`, () => {
      let cur = w;
      for (const t of [...quests.map((q) => (s: Walk) => this.quest(s, q.id)), ...spots.map((p) => (s: Walk) => this.take(s, p))]) {
        cur = t(cur) ?? cur;
        if ((cur.items[id] ?? 0) >= n) return cur;
      }
      return null;
    });
  }

  private take(w: Walk, p: PlacedItemDef): Walk | null {
    return this.guard(`p:${p.id}`, () => {
      const at = this.needs(w, p.requireFlags);
      const r = at && this.goTo(at, p.mapId);
      if (!r || !placedItemOpen(p, r.flags, r.openedSpots)) return null;
      const next = copy(r);
      for (const x of placedRewards(p)) if ('item' in x) add(next, x.item, x.count ?? 1);
      if (p.flag) next.flags.push(p.flag); else next.openedSpots.push(p.id);
      next.log.push(`take ${p.id}`);
      return settle(next);
    });
  }

  private openQuest(w: Walk, q: GameQuestDef): Walk | null {
    if (w.questsDone.includes(q.id)) return null;
    const ready = this.needs(w, q.requireFlags, q.requireItems);
    const at = ready && this.goTo(ready, mapOf(allNpcs().find((n) => n.id === q.npcId)!));
    return at && questOpen(at, q) ? at : null;
  }
  private quest(w: Walk, id: string): Walk | null {
    if (w.questsDone.includes(id)) return w;
    const q = gameQuestById(id);
    if (!q) return null;
    return this.guard(`q:${id}`, () => {
      let r = this.openQuest(w, q);
      const battle = q.startBattle ? storyBattleById(q.startBattle) : undefined;
      if (r && battle && storyBattleOpen(battle, undefined, r.flags)) r = this.fight(r, battle);
      const o = q.objective;
      if (r && o.kind === 'collect') r = this.item(r, o.itemId, o.count);
      if (r && o.kind === 'talk') r = this.goTo(r, mapOf(allNpcs().find((n) => n.id === o.npcId)!));
      if (!r) return null;
      const next = copy(r);
      if (o.kind === 'collect') { next.items[o.itemId]! -= o.count; if (next.items[o.itemId]! <= 0) delete next.items[o.itemId]; }
      if (q.reward?.itemId) add(next, q.reward.itemId, q.reward.count ?? 0);
      next.questsDone.push(id);
      next.log.push(`quest ${id}`);
      return this.scriptedShows(settle(next));
    });
  }
  /** 一度きりの台本負けは、行けるようになったらすぐ済ませる (飛ばすと、終盤まで相手がその場に残る)。 */
  private scriptedShows(w: Walk): Walk {
    for (const b of storyBattles()) {
      if (!b.scripted || !battleOpen(w, b)) continue;
      const maps = reachable(w);
      if ([...fieldMonsters().filter((m) => m.battleId === b.id).map((m) => m.mapId), ...allNpcs().filter((n) => npcAltLineFor(n, w.flags, w.items)?.battle === b.id).map(mapOf)].some((m) => maps.has(m))) return this.scriptedShows(this.fight(w, b));
    }
    return w;
  }

  private openBattle(w: Walk, b: StoryBattleDef): Walk | null {
    return this.guard(`b:${b.id}`, () => this.first([
      ...allNpcs().flatMap((n) => (n.altLines ?? []).filter((a) => a.battle === b.id).map((a) => () => {
        const ready = this.needs(w, a.flags, a.items);
        const at = ready && this.goTo(ready, mapOf(n));
        return at && battleOpen(at, b) ? at : null;
      })),
      ...fieldMonsters().filter((m) => m.battleId === b.id).map((m) => () => {
        const ready = this.needs(w, m.requireFlags);
        const at = ready && this.goTo(ready, m.mapId);
        return at && battleOpen(at, b) ? at : null;
      }),
      // 受注で始まる戦い: 受注の条件までそろえる (受注と戦闘は quest が済ませる)。
      ...gameQuests().filter((q) => q.startBattle === b.id).map((q) => () => this.openQuest(w, q)),
    ]));
  }
  private fight(w: Walk, b: StoryBattleDef): Walk {
    const decision = b.scripted ? 'lose' : 'win';
    return settle({ ...w, flags: flagsAfterStoryBattle(b, decision, w.flags), log: [...w.log, `${decision} ${b.id}`] });
  }
}

/** core の受注の条件 (edge の handleQuestAccept と同じ) で、いま受けられるか。 */
export const questOpen = (w: Walk, q: GameQuestDef): boolean =>
  !w.questsDone.includes(q.id) && (q.requireFlags ?? []).every((f) => w.flags.includes(f)) && itemsSatisfied(q.requireItems, w.items);

/** いま始められる戦いか (隣の人のいまのセリフ・置かれた敵・受注)。 */
export function battleOpen(w: Walk, b: StoryBattleDef): boolean {
  if (!storyBattleOpen(b, undefined, w.flags)) return false;
  return allNpcs().some((n) => !npcGone(n, w.flags) && npcAltLineFor(n, w.flags, w.items)?.battle === b.id)
    || fieldMonsters().some((m) => m.battleId === b.id && storyBattleOpen(b, m.requireFlags, w.flags))
    || gameQuests().some((q) => q.startBattle === b.id && questOpen(w, q));
}
export const targetOpen = (w: Walk, t: Target): boolean =>
  'quest' in t ? questOpen(w, gameQuestById(t.quest)!) : battleOpen(w, storyBattleById(t.battle)!);

/** 目的の相手。 */
export function targetNpc(t: Target, w: Walk): NpcDef | undefined {
  if ('quest' in t) return allNpcs().find((n) => n.id === gameQuestById(t.quest)?.npcId);
  return allNpcs().find((n) => npcAltLineFor(n, w.flags, w.items)?.battle === t.battle);
}

const SIDES = [[0, 1], [-1, 0], [1, 0], [0, -1]] as const;
/** 相手の隣の歩けるマス (門のマスは避ける)。 */
export function besidePlace(npc: NpcDef): Place | null {
  const mapId = mapOf(npc);
  for (const [dx, dy] of SIDES) {
    const x = npc.x + dx, y = npc.y + dy;
    if (walkableIn(mapId, x, y, isWalkableAt) && !gateAt(mapId, x, y) && (mapId === WORLD_MAP_ID || inside(mapId, x, y))) return { mapId, x, y };
  }
  return null;
}
const inside = (mapId: string, x: number, y: number): boolean => { const m = interiorById(mapId)!; return x >= 0 && y >= 0 && x < m.size && y < m.size; };

/** そこから歩いて町のマスか町の中へ出られるか。門の鍵は w で見る。見るマスは上限まで。 */
export function canWalkToTown(w: Walk, from: Place, limit = 400_000): boolean {
  const key = (p: Place) => `${p.mapId}:${p.x},${p.y}`;
  const seen = new Set([key(from)]);
  const queue: Place[] = [from];
  for (let i = 0; i < queue.length && i < limit; i++) {
    const p = queue[i]!;
    const map = interiorById(p.mapId);
    for (const [dx, dy] of SIDES) {
      let next: Place = map ? { mapId: p.mapId, x: p.x + dx, y: p.y + dy } : { mapId: p.mapId, x: (p.x + dx + WORLD_SIZE) % WORLD_SIZE, y: (p.y + dy + WORLD_SIZE) % WORLD_SIZE };
      const out = map && interiorExitFor(map, next.x, next.y);
      if (out) next = { mapId: out.mapId, x: out.x, y: out.y };
      else {
        if (!walkableIn(next.mapId, next.x, next.y, isWalkableAt)) continue;
        if (next.mapId === WORLD_MAP_ID && townAt(next.x, next.y)) return true; // 町のマスは門を兼ねるので、門をくぐる前に見る
        const gate = gateAt(next.mapId, next.x, next.y);
        if (gate) { if (!gateOpen(gate, w.flags, w.items)) continue; next = { mapId: gate.to.mapId, x: gate.to.x, y: gate.to.y }; }
      }
      if (!seen.has(key(next))) { seen.add(key(next)); queue.push(next); }
    }
  }
  return false;
}
