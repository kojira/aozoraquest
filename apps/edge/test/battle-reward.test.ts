import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { TEST_MONSTERS } from '../../../packages/core/src/__tests__/helpers/monster-fixture';
import { applyBattleOutcome, type BattleOutcomeInput } from '../src/battle-reward';
import { MONSTERS, battleXpFor, jobXpToNextLevelFor, BATTLE_TUNING, setGameQuests, setNpcs } from '@aozoraquest/core';
import * as coreForTest from '@aozoraquest/core';
import { emptyState, type GameState } from '../src/game-state';

const base = (over: Partial<GameState> = {}): GameState => ({ ...emptyState('did:plc:alice', '2026-07-19T00:00:00.000Z'), power: 5, ...over });
// tier1 の実在モンスター (ドロップ表を持つ) を使う。
const mon = MONSTERS.find((m) => m.tier === 1 && m.drops.length > 0)!;
const input = (over: Partial<BattleOutcomeInput> = {}): BattleOutcomeInput => ({ outcome: 'win', monsterId: mon.id, archetype: 'warrior', luk: 10, rewardSeed: 12345, lossSeed: 67890, rewarded: true, ...over });

describe('battle-reward (fail-closed 報酬確定)', () => {
  it('rewarded=false は state を一切変えない (パワー無し=練習)', () => {
    const s = base({ power: 0, playerXp: 100 });
    for (const outcome of ['win', 'lose', 'fled', 'monster-fled'] as const) {
      const { next } = applyBattleOutcome(s, input({ outcome, rewarded: false }));
      expect(next).toBe(s); // 参照ごと不変
    }
  });

  it('rewarded=false でも決着したなら unrewarded を返す (無言で終わらせない)', () => {
    // 「勝ったのに何も起きない」を黙って通すと、経験値が入ったように見えて実は
    // 入っていない、という最悪の見え方になる。
    const s = base({ power: 0 });
    for (const outcome of ['win', 'lose'] as const) {
      expect(applyBattleOutcome(s, input({ outcome, rewarded: false })).awarded, outcome).toEqual({ unrewarded: true });
    }
    // 逃走・敵の逃走は、パワーがあっても元から無報酬。ここで理由を出すと
    // 「パワーがあれば得られたはず」という嘘になる。
    for (const outcome of ['fled', 'monster-fled'] as const) {
      expect(applyBattleOutcome(s, input({ outcome, rewarded: false })).awarded, outcome).toEqual({});
    }
  });

  it('勝ち: +XP (player/job 両方) + ドロップ + パワー1消費', () => {
    const s = base({ power: 3, playerXp: 50, jobXp: { warrior: 20 } });
    const { next, awarded } = applyBattleOutcome(s, input({ outcome: 'win' }));
    const xp = battleXpFor(mon.id);
    expect(next.playerXp).toBe(50); // #507/#508: プレイヤー XP は増えない (戦闘力に影響しないため)
    expect(next.jobXp.warrior).toBe(20 + xp);
    expect(next.power).toBe(2); // 3-1
    expect(awarded.xp).toBe(xp);
    expect(awarded.powerSpent).toBe(1);
    // ドロップは materials に加算 (item→個数)
    for (const item of awarded.drops ?? []) expect(next.materials[item]).toBeGreaterThanOrEqual(1);
  });

  it('勝ち: 決定的 (同じ seed なら同じドロップ) = リトライ安全', () => {
    const s = base();
    const a = applyBattleOutcome(s, input({ outcome: 'win' }));
    const b = applyBattleOutcome(s, input({ outcome: 'win' }));
    expect(a.awarded.drops).toEqual(b.awarded.drops);
    expect(a.next).toEqual(b.next);
  });

  it('群れ勝ち (#453): enemyIds の頭数分 XP を合算し各敵でドロップ試行', () => {
    const s = base({ power: 3, playerXp: 0, jobXp: {} });
    const ids = [mon.id, mon.id, mon.id]; // 3体
    const { next, awarded } = applyBattleOutcome(s, input({ outcome: 'win', enemyIds: ids }));
    const expectXp = ids.reduce((a, id) => a + battleXpFor(id), 0);
    expect(next.jobXp.warrior).toBe(expectXp); // 3体分の XP 合算 (ジョブ XP のみ)
    expect(next.playerXp).toBe(0); // プレイヤー XP は増えない (#507/#508)
    expect(next.jobXp.warrior).toBe(expectXp);
    expect(awarded.xp).toBe(expectXp);
    expect(next.power).toBe(2); // パワー消費は 1 戦闘 1 回 (頭数に依らない)
    // 各敵で別 seed のドロップ試行 → 単体戦より総ドロップ数は増える傾向 (seed 固定なので決定的)。
    const solo = applyBattleOutcome(s, input({ outcome: 'win' }));
    expect(awarded.xp!).toBeGreaterThan(solo.awarded.xp!); // 3体 > 1体
  });

  it('群れ勝ち: 異なる id の敵は各 id の XP を正しく合算 (id 取り違えなし)', () => {
    const withDrops = MONSTERS.filter((m) => m.tier === 1 && m.drops.length > 0);
    const [a, b] = [withDrops[0]!, withDrops[1]!];
    const s = base({ playerXp: 0, jobXp: {} });
    const { next } = applyBattleOutcome(s, input({ outcome: 'win', enemyIds: [a.id, b.id] }));
    expect(next.jobXp.warrior).toBe(battleXpFor(a.id) + battleXpFor(b.id)); // A+B の XP (取り違えなら 2*A 等になる)
    expect(next.playerXp).toBe(0); // プレイヤー XP は増えない (#507/#508)
  });

  it('群れ報酬の後方互換: enemyIds 省略 = enemyIds:[monsterId] = 従来の単体計算', () => {
    const s = base();
    const omitted = applyBattleOutcome(s, input({ outcome: 'win' }));
    const single = applyBattleOutcome(s, input({ outcome: 'win', enemyIds: [mon.id] }));
    expect(omitted.next).toEqual(single.next); // 完全一致 (rewardSeed をそのまま使う)
    expect(omitted.awarded).toEqual(single.awarded);
  });

  it('負け: 素材ロス + パワー1消費のみ (XP は入らない #621)', () => {
    const s = base({ power: 2, playerXp: 80, jobXp: { warrior: 20 }, materials: { herb: 3, ore: 2 } });
    const { next, awarded } = applyBattleOutcome(s, input({ outcome: 'lose' }));
    // **負けでは XP が動かない。** 固定額を配ると tier1 の弱い敵で
    // 「負けたほうが多い」逆転が起きる (実測で 3 種該当)。
    expect(next.jobXp.warrior).toBe(20);
    expect(next.playerXp).toBe(80); // プレイヤー XP は増えない (#507/#508)
    expect(awarded.xp).toBeUndefined();
    expect(next.power).toBe(1); // 2-1
    expect(awarded.powerSpent).toBe(1);
    // materialsLost があれば materials が減っている
    if ((awarded.materialsLost ?? []).length) {
      const totalBefore = 3 + 2;
      const totalAfter = Object.values(next.materials).reduce((a, b) => a + b, 0);
      expect(totalAfter).toBeLessThan(totalBefore);
    }
  });

  it('素材が 0 になったらキーごと消す (負の在庫を作らない)', () => {
    const s = base({ materials: { herb: 1 } });
    const { next } = applyBattleOutcome(s, input({ outcome: 'lose', luk: 0 }));
    for (const v of Object.values(next.materials)) expect(v).toBeGreaterThan(0);
  });

  it('逃走 / 敵の逃走は決着扱いにしない (XP・ドロップ・パワー消費なし)', () => {
    // rewarded=true でも monster-fled は無報酬 = はぐれメタルに逃げられたら XP も素材もゼロ。
    const s = base({ power: 3, playerXp: 100, jobXp: { warrior: 20 }, materials: { herb: 2 } });
    for (const outcome of ['fled', 'monster-fled'] as const) {
      const { next, awarded } = applyBattleOutcome(s, input({ outcome }));
      expect(next.power).toBe(3); // パワー温存
      expect(next.playerXp).toBe(100); // XP 変わらず
      expect(next.jobXp.warrior).toBe(20);
      expect(next.materials).toEqual({ herb: 2 }); // 素材変わらず
      expect(awarded).toEqual({});
    }
  });
});

describe('レベルアップで HP/MP 全回復 (#534)', () => {
  const at = (jobXp: number): GameState => ({
    did: 'did:plc:x', activeQuests: [], power: 10, playerXp: 0, jobXp: { warrior: jobXp }, materials: {},
    gear: [], x: 0, y: 0, carryHp: 3, carryMp: 1, version: 2, updatedAt: '',
  });
  const win = (state: GameState) => applyBattleOutcome(state, {
    outcome: 'win', monsterId: 'sky-slime', archetype: 'warrior', luk: 0,
    rewardSeed: 1, lossSeed: 2, rewarded: true,
  });

  it('Lv が上がった決着では leveledUp が返る', () => {
    // warrior の Lv2 しきい値の 1 手前から、そらいろスライム (XP3) を倒して超える
    const th = jobXpToNextLevelFor('warrior', 0).next;
    const r = win(at(th - 1));
    expect(r.awarded.leveledUp).toMatchObject({ from: 1, to: 2 });
  });

  it('Lv が上がらない決着では leveledUp を返さない', () => {
    const r = win(at(0));
    expect(r.awarded.leveledUp).toBeUndefined();
  });

  it('負けでは Lv が上がらない (XP が入らないため #621)', () => {
    // 以前は僅かな xpLose で負けてもレベルが上がることがあった。敗北 XP を
    // やめたので、あと 1 XP の状態で負けても上がらない。
    const th = jobXpToNextLevelFor('warrior', 0).next;
    const r = applyBattleOutcome(at(th - 1), {
      outcome: 'lose', monsterId: 'sky-slime', archetype: 'warrior', luk: 0,
      rewardSeed: 1, lossSeed: 2, rewarded: true,
    });
    expect(r.awarded.leveledUp).toBeUndefined();
    expect(r.next.jobXp.warrior).toBe(th - 1); // XP も動かない
  });

  it('パワー無し (練習) では Lv も上がらない', () => {
    const th = jobXpToNextLevelFor('warrior', 0).next;
    const r = applyBattleOutcome(at(th - 1), {
      outcome: 'win', monsterId: 'sky-slime', archetype: 'warrior', luk: 0,
      rewardSeed: 1, lossSeed: 2, rewarded: false,
    });
    expect(r.awarded.leveledUp).toBeUndefined();
    expect(r.next.jobXp).toEqual({ warrior: th - 1 });
  });
});

describe('レベルアップの内訳', () => {
  const th = jobXpToNextLevelFor('warrior', 0).next;
  const at = (jobXp: number): GameState => ({
    did: 'did:plc:x', activeQuests: [], power: 10, playerXp: 0, jobXp: { warrior: jobXp }, materials: {},
    gear: [], x: 0, y: 0, carryHp: 3, carryMp: 1, version: 1, updatedAt: '',
  });

  it('上がったステータスの内訳を返す (「上がった」だけでは何が良くなったか分からない)', () => {
    const r = applyBattleOutcome(at(th - 1), input({ baseStats: [20, 18, 22, 30, 15] }));
    expect(r.awarded.leveledUp?.gains?.length).toBeGreaterThan(0);
    for (const g of r.awarded.leveledUp!.gains!) {
      expect(g.label).toBeTruthy();
      expect(g.delta).toBeGreaterThan(0);
    }
  });

  it('新しく覚えたとくぎを返す (気づかないと使われない)', () => {
    // 戦士がとくぎを覚える境目を探して、その手前から 1 つ上げる
    const { skillsForJob, jobXpCurveFor } = coreForTest;
    let found: { from: number; to: number } | null = null;
    for (let lv = 1; lv < 20; lv++) {
      if (skillsForJob('warrior', lv + 1).length > skillsForJob('warrior', lv).length) { found = { from: lv, to: lv + 1 }; break; }
    }
    expect(found, '戦士がとくぎを覚えるレベルがある').not.toBeNull();
    const xpAt = (lv: number) => jobXpCurveFor('warrior').find((e: readonly [number, number]) => e[0] === lv)?.[1] ?? 0;
    const r = applyBattleOutcome(at(xpAt(found!.to) - 1), input({ baseStats: [20, 18, 22, 30, 15] }));
    expect(r.awarded.leveledUp?.learned?.length).toBeGreaterThan(0);
  });

  it('素ステが無ければ内訳を省く (職の基準値だけで出すと実際の伸びとずれる)', () => {
    const r = applyBattleOutcome(at(th - 1), input({}));
    expect(r.awarded.leveledUp?.from).toBe(1);
  });
});

describe('ゲーム内クエストの討伐カウント (#423/#659)', () => {
  const Q = { id: 'q1', title: 'たいじ', npcId: 'n1', intro: ['たのむ'], done: ['ありがとう'], objective: { kind: 'defeat' as const, monsterId: mon.id, count: 3 } };
  const withQuest = (fn: () => void) => {
    setNpcs([{ id: 'n1', name: 'そんちょう', x: 1, y: 1, lines: ['やあ'] }]);
    setGameQuests([Q]);
    try { fn(); } finally { setGameQuests(null); setNpcs(null); }
  };

  it('one win advances all matching defeat quests, not other monsters, collect or unknown IDs', () => withQuest(() => {
    const other = MONSTERS.find(m => m.id !== mon.id)!;
    setGameQuests([Q, { ...Q, id: 'q2', objective: { ...Q.objective, count: 5 } },
      { ...Q, id: 'q3', objective: { ...Q.objective, monsterId: other.id } },
      { ...Q, id: 'q4', objective: { kind: 'collect', itemId: 'herb', count: 2 } }]);
    const activeQuests = ['q1', 'q2', 'q3', 'q4', 'unknown'].map(id => ({ id, progress: 1 }));
    const s = base({ activeQuests });
    expect(applyBattleOutcome(s, input({ outcome: 'win', enemyIds: [mon.id, mon.id] })).next.activeQuests)
      .toEqual(activeQuests.map((q, i) => ({ ...q, progress: i < 2 ? 3 : 1 })));
    for (const outcome of ['lose', 'fled', 'monster-fled'] as const) {
      expect(applyBattleOutcome(s, input({ outcome })).next.activeQuests).toEqual(activeQuests);
    }
    expect(applyBattleOutcome(s, input({ outcome: 'win', rewarded: false })).next.activeQuests).toEqual(activeQuests);
  }));

  it('対象でないモンスター・負け・練習戦では進まない', () => withQuest(() => {
    const other = MONSTERS.find((m) => m.id !== mon.id)!;
    const s = base({ activeQuests: [{ id: 'q1', progress: 1 }] });
    expect(applyBattleOutcome(s, input({ outcome: 'win', monsterId: other.id })).next.activeQuests).toEqual([{ id: 'q1', progress: 1 }]);
    expect(applyBattleOutcome(s, input({ outcome: 'lose' })).next.activeQuests).toEqual([{ id: 'q1', progress: 1 }]);
    expect(applyBattleOutcome(base({ power: 0, activeQuests: [{ id: 'q1', progress: 1 }] }), input({ outcome: 'win', rewarded: false })).next.activeQuests).toEqual([{ id: 'q1', progress: 1 }]);
  }));
});

describe('貴重な装備のまれなドロップ (D-RARE-GEAR-001)', () => {
  const PIECE = { id: 'pc-test-ribbon', name: 'くもいろのリボン', slot: 'head' as const, kind: 'cloth' as const, bonus: { def: 2 }, grade: 1 as const, price: { power: 0, materials: 0 }, precious: true };
  beforeAll(() => {
    coreForTest.setItemOverrides({ items: coreForTest.activeItems(), equipment: [...coreForTest.activeEquipment(), PIECE] });
    coreForTest.setMonsterOverrides([...coreForTest.activeMonsters().filter((m) => m.id !== mon.id), { ...mon, gearDrop: { equipment: PIECE.id, permille: 1000 } }]);
  });
  afterAll(() => { coreForTest.setItemOverrides(null); coreForTest.setMonsterOverrides(TEST_MONSTERS); });

  it('勝つと持ち物に入り、awarded.gearDrops で知らせる (rkey drop-<seed>-<i>。リトライで同じ結果)', () => {
    const { next, awarded } = applyBattleOutcome(base(), input());
    expect(awarded.gearDrops).toEqual([PIECE.id]);
    expect(next.pieces).toEqual([{ rkey: 'drop-12345-0', itemId: PIECE.id, level: 0 }]);
    expect(applyBattleOutcome(base(), input()).next.pieces).toEqual(next.pieces);
  });

  it('持ち物がいっぱいなら入れず、gearDropsLost で知らせる', () => {
    const full = Array.from({ length: 100 }, (_, i) => ({ rkey: `p${i}`, itemId: 'wp-knife', level: 0 }));
    const { next, awarded } = applyBattleOutcome(base({ pieces: full }), input());
    expect(awarded.gearDrops).toBeUndefined();
    expect(awarded.gearDropsLost).toEqual([PIECE.id]);
    expect(next.pieces).toHaveLength(100);
  });

  it('負け・パワー無しでは落ちない', () => {
    expect(applyBattleOutcome(base(), input({ outcome: 'lose' })).awarded.gearDrops).toBeUndefined();
    expect(applyBattleOutcome(base(), input({ rewarded: false })).next.pieces).toBeUndefined();
  });
});

// D-DIAG-GATE-001: 見習いで積んだ XP は、記録の無い最初の職へ引き継ぐ。
describe('見習いの経験値の引き継ぎ', () => {
  it('見習いの勝ちは jobXp.novice に積む', () => {
    const { next } = applyBattleOutcome(base({ jobXp: { novice: 40 } }), input({ archetype: 'novice' }));
    expect(next.jobXp.novice).toBeGreaterThan(40);
  });
  it('診断した最初の職は見習いの XP から積む。記録のある職はその値から', () => {
    const first = applyBattleOutcome(base({ jobXp: { novice: 40 } }), input({ archetype: 'warrior' })).next;
    expect(first.jobXp.warrior).toBeGreaterThan(40);
    const own = applyBattleOutcome(base({ jobXp: { novice: 400, warrior: 10 } }), input({ archetype: 'warrior' })).next;
    expect(own.jobXp.warrior).toBeLessThan(400);
    expect(own.jobXp.warrior).toBeGreaterThan(10);
  });
});
