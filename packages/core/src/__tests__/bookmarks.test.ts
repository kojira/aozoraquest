/** 節目 (D-BOOKMARK-001)。データはすべて作り物。 */
import { describe, expect, it } from 'vitest';
import {
  BOND_TUNING, bookmarkProgress, bookmarkWorldIssue, canEquip, EQUIPMENT_BY_ID, isGeneratedRecruitId, jobGradeSet, jobLevelFromXp, MAX_FLAGS, MAX_OPENED_SPOTS,
  partyDefsOf, validateBookmarks, worldOverlay, type BookmarkDef,
} from '../index.js';

const town = worldOverlay().towns[0]!;
const bm = (over: Partial<BookmarkDef> = {}): BookmarkDef => ({
  id: 'test-a', name: 'テストの節目', description: 'ためし用', level: 11, gearGrade: 2,
  allies: [{ name: 'アル', archetype: 'warrior', line: 'いこう。' }, { name: 'ベル', archetype: 'mage', line: 'はい。' }],
  flags: ['test_a', 'test_b'], questsDone: [], activeQuests: [], keyItems: {}, openedSpots: ['spot-a'],
  position: { x: town.x, y: town.y }, lastTown: { x: town.x, y: town.y },
  adventurerRank: 3, bond: 60, battleWins: 40, power: 200, items: { herb: 3 }, ...over,
});
const many = (n: number, p: string) => Array.from({ length: n }, (_, i) => `${p}${i}`);

describe('節目の検証', () => {
  it('上限ちょうどは通し、1 つでも超えたら切り捨てずに断る', () => {
    expect(() => validateBookmarks([bm({ flags: many(MAX_FLAGS, 'f'), openedSpots: many(MAX_OPENED_SPOTS, 's') })])).not.toThrow();
    expect(() => validateBookmarks([bm({ flags: many(MAX_FLAGS + 1, 'f') })])).toThrow(/フラグが多すぎる/);
    expect(() => validateBookmarks([bm({ openedSpots: many(MAX_OPENED_SPOTS + 1, 's') })])).toThrow(/取った場所が多すぎる/);
  });

  it.each<[string, Partial<BookmarkDef>, RegExp]>([
    ['曲線に無い Lv (xpForAllyLevel は黙って丸める)', { level: 1000 }, /Lv/],
    ['無い装備の段', { gearGrade: 7 }, /装備の段/],
    ['ランクで連れていけない人数', { adventurerRank: 2 }, /人数/],
    ['無い職', { allies: [{ name: 'x', archetype: 'nobody' as never, line: 'x' }] }, /職/],
    ['同じフラグの重なり', { flags: ['test_a', 'test_a'] }, /重複/],
    ['上限を超えるきずな', { bond: BOND_TUNING.max + 1 }, /きずな/],
    ['きずなの欄が無い', { bond: undefined as never }, /きずな/],
    ['小数のパワー (PDS が拒む)', { power: 1.5 }, /パワー/],
  ])('%s は断る', (_n, over, msg) => {
    expect(() => validateBookmarks([bm(over)])).toThrow(msg);
  });

  it('id の重なりは断る', () => {
    expect(() => validateBookmarks([bm(), bm()])).toThrow(/重複/);
  });

  it('いまのワールドに無い依頼・どうぐ・マップ・町は理由を返す', () => {
    expect(bookmarkWorldIssue(bm())).toBeNull();
    expect(bookmarkWorldIssue(bm({ questsDone: ['no-such-quest'] }))).toMatch(/no-such-quest/);
    expect(bookmarkWorldIssue(bm({ items: { 'no-such-item': 1 } }))).toMatch(/no-such-item/);
    expect(bookmarkWorldIssue(bm({ position: { mapId: 'no-such-map', x: 1, y: 1 } }))).toMatch(/no-such-map/);
    expect(bookmarkWorldIssue(bm({ lastTown: { x: town.x + 1, y: town.y } }))).toMatch(/最後の町/);
  });
});

describe('節目から進み具合を作る', () => {
  it('主人公と仲間が その Lv・その段の装備になり、着ている品は 1 人 1 つずつ持っている', () => {
    const p = bookmarkProgress(bm(), 'warrior');
    expect(jobLevelFromXp(p.jobXp.warrior!, 'warrior')).toBe(11);
    expect(partyDefsOf(p.party!, () => undefined, 1).map((a) => [a.name, a.archetype, a.level])).toEqual([['アル', 'warrior', 11], ['ベル', 'mage', 11]]);
    expect(p.party!.ids.every(isGeneratedRecruitId)).toBe(true);
    const worn = [p.gearSel, ...Object.values(p.party!.gear)].flatMap((g) => Object.values(g)).map((v) => v.id);
    expect(worn.length).toBeGreaterThan(0);
    expect(worn.every((id) => EQUIPMENT_BY_ID[id]!.grade === 2)).toBe(true);
    expect(p.pieces.map((x) => x.itemId).sort()).toEqual([...worn].sort());
    expect(new Set(p.pieces.map((x) => x.rkey)).size).toBe(p.pieces.length);
    expect(Object.values(p.gearSel).map((v) => v.id).sort()).toEqual(jobGradeSet('warrior', 2).sort());
  });

  it('きずなを連れている全員に入れる。0 なら欄を作らない (きずなの付いていない仲間と同じ形)', () => {
    const p = bookmarkProgress(bm(), 'warrior').party!;
    expect(p.bond).toEqual(Object.fromEntries(p.ids.map((id) => [id, 60])));
    expect(bookmarkProgress(bm({ bond: 0 }), 'warrior').party).not.toHaveProperty('bond');
  });

  it('診断の無い人は見習いのまま、見習いが着られる品だけを着る', () => {
    const p = bookmarkProgress(bm(), 'novice');
    expect(Object.keys(p.jobXp)).toEqual(['novice']);
    expect(Object.values(p.gearSel).every((v) => canEquip('novice', EQUIPMENT_BY_ID[v.id]!))).toBe(true);
  });

  it('定義の配列を共有しない (書き換えても次の適用に響かない)', () => {
    const def = bm({ keyItems: { herb: 1 } });
    const p = bookmarkProgress(def, 'warrior');
    expect(p.materials).toEqual({ herb: 4 });
    p.flags.push('x'); p.openedSpots.push('x');
    expect(bookmarkProgress(def, 'warrior').flags).toEqual(['test_a', 'test_b']);
    expect(def.openedSpots).toEqual(['spot-a']);
  });
});
