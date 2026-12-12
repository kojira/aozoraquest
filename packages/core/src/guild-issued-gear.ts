/**
 * **ギルドの貸し出し** (D-T2HUB-001)。tier2 の手前と先のギルドで雇った仲間は、ギルドの段の 武器と胴 を借りて来る。
 *
 * 通しプレイで、雇った仲間 (Lv10〜12) が はだか (+ ぬののふく) のまま tier2 の 1 撃 10〜37 を受けて毎戦のように倒れた。
 * 仲間の装備は 主人公が 魔石で作って渡すしかなく、魔石は主人公の装備でほぼ尽きる (sim: 仲間の 2 段目は買えない)。
 * - 貸し出すのは 帯 3 の tier1 (こだま・あぜみち・ななくさ・むぎばたけ) と tier2 以上のギルド。ふたば・ほむら は貸さない (1〜2 章は変えない)。
 * - 品は その職の その段の 1 式 (jobGradeSet) の 武器と胴。段は ギルドの街の店の段 (townShopGrade。あぜみち は 2)。
 *   tier3 から先 (D-T3ALLY-001) は 町の段 − 1 (おにび 2・さかみち 3・おおわし 4・やまねこ 5)。
 * - 貸し出しの品は もちもの (pieces) に入らない = うれない・きたえられない・出品できない (ひきとり 0)。
 *   party.issued に持ち、partyDefsOf が 仲間の装備の空いた部位に足す (戦闘・フィールド・画面が同じ形を見る)。
 * - 仲間がその部位に 自分の品を着たら、貸し出しの品は返す (消える。もちものには戻らない)。仲間をはずしても消える。
 */
import { jobGradeSet } from './job-shop-set.js';
import { EQUIPMENT_BY_ID, townShopGrade, type EquipSlot, type GearSelection } from './equipment.js';
import { bandForRegion, regionOf, tierForRegion, townAt } from './world.js';
import type { Archetype } from './types.js';

/** 貸し出す部位。 */
export const ISSUED_SLOTS: readonly EquipSlot[] = ['weapon', 'armor'];

/**
 * **tier3 から先のギルドは 町の段より 1 つ下を貸す** (D-T3ALLY-001)。前は貸さなかった (壁が 10〜20 ポイント低くなるため。#1160)。
 * 通しプレイで おにび → さかみち を 28 回全滅し、雇ったままの仲間 (はだか) が 2〜5 戦で倒れていた。仲間の品は 1 品 魔石 7〜14 個で、
 * 主人公の 1 式のあとには ほぼ買えない。sim (道の敵の倍率を合わせたあと): おにび → さかみち の全滅/1 回の道 は
 * はだか 7.4 回 → 1 つ下の貸し出し 1.0 回。主人公が 1 段下なら 7.4 回 (装備の壁は主人公の段に残る)。
 */
export const LATER_TIER_ISSUE_DROP = 1;

/** 画面に出す名札 (仲間の装備で「ギルドの貸し出し」)。 */
export const ISSUED_GEAR_LABEL = 'ギルドの貸し出し';

/** そのギルドの街 (フィールドの座標) で 貸し出す段。貸さないギルドは 0。 */
export function guildIssueGrade(at: { x: number; y: number } | undefined): number {
  if (!at) return 0;
  const region = regionOf(at.x, at.y);
  const tier = tierForRegion(region);
  if (tier === 1 && bandForRegion(region) < 3) return 0;
  const town = townAt(at.x, at.y);
  const grade = town ? townShopGrade(town) : tier;
  return tier >= 3 ? grade - LATER_TIER_ISSUE_DROP : grade;
}

/** 雇った仲間に貸し出す品 (武器と胴。強化値 0)。貸さないギルド (段 0) は空。 */
export function guildIssuedGear(archetype: Archetype, grade: number): GearSelection {
  if (grade <= 0) return {};
  const out: GearSelection = {};
  for (const id of jobGradeSet(archetype, grade)) {
    const slot = EQUIPMENT_BY_ID[id]?.slot;
    if (slot && ISSUED_SLOTS.includes(slot)) out[slot] = { id, level: 0 };
  }
  return out;
}

/** 自分の品を着た部位の貸し出しを返したあと (残りが無ければ undefined)。 */
export function issuedAfterEquip(issued: GearSelection | undefined, own: GearSelection | undefined): GearSelection | undefined {
  if (!issued) return undefined;
  const out: GearSelection = {};
  for (const slot of ISSUED_SLOTS) if (issued[slot] && !own?.[slot]) out[slot] = issued[slot];
  return Object.keys(out).length ? out : undefined;
}

/** 仲間が着る装備: 自分の品に、空いた部位の貸し出しを足す。 */
export function withIssuedGear(own: GearSelection | undefined, issued: GearSelection | undefined): GearSelection | undefined {
  if (!issued) return own;
  const out: GearSelection = { ...own };
  for (const slot of ISSUED_SLOTS) if (!out[slot] && issued[slot]) out[slot] = issued[slot];
  return Object.keys(out).length ? out : undefined;
}
