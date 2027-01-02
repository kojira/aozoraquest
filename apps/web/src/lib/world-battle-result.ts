import { EQUIPMENT_BY_ID, ITEMS, withCharacterNames } from '@aozoraquest/core';
import type { ServerAward } from '@/lib/world-server';
import { bondUpLines } from '@/lib/bond-view';
import { emptyPowerResultLines } from '@/lib/power-hint';

/**
 * 決着後の報酬メッセージ行 (経験値・素材・敗北・レベルアップ)。報酬を「同じ固定サイズの
 * メッセージ窓」に畳んで出す (別パネルを出すと枠がでかくなり認知負荷)。空になるのは
 * 実質「逃走 (fled = 経験値もドロップも無し)」のみで、その時は即マップへ戻す。
 */
export function battleResultLines(
  awarded: ServerAward,
  outcome: string,
  /** 敗北時に運ばれた街の名前 (分からなければ null)。 */
  loseTownName: string | null,
  /** 台本負けのストーリー戦。負けても何も失わず、その場に残る。 */
  scripted = false,
): string[] {
  if (scripted && outcome === 'lose') return ['目の前が暗くなった……。'];
  const drops = awarded.drops ?? [];
  const lost = awarded.materialsLost ?? [];
  const dropCounts = new Map<string, number>();
  for (const d of drops) dropCounts.set(d, (dropCounts.get(d) ?? 0) + 1);
  const lostCounts = new Map<string, number>();
  for (const d of lost) lostCounts.set(d, (lostCounts.get(d) ?? 0) + 1);
  const nameOf = (id: string) => withCharacterNames(ITEMS[id]?.name ?? id);
  const resultLines: string[] = [];
  // 負けは、地図へ移ったあとの窓で 1 行ずつ送る (D-DEFEAT-001)。どこにいるかを最初に言う。
  if (outcome === 'lose') {
    resultLines.push(loseTownName ? `倒れてしまった…気がつくと「${loseTownName}」で手当てされていた。` : '倒れてしまった…気がつくと街で手当てされていた。');
  }
  // **パワー不足で報酬が出なかったことを必ず言う**。
  // 黙って何も起きないと「経験値が入ったように見えて実は入っていない」になる。
  if (awarded.unrewarded) {
    resultLines.push('あおぞらパワーが足りなかった…');
    resultLines.push('けいけんちも素材も得られなかった。');
    // わけ と ひとこと は物語のことばで (会話データ power.empty。D-EARLY-003)。
    resultLines.push(...emptyPowerResultLines());
  }
  if (awarded.xp && awarded.xp > 0) resultLines.push(`けいけんちを${awarded.xp}獲得！`);

  for (const [id, n] of dropCounts) resultLines.push(`${nameOf(id)}${n > 1 ? ` ×${n}` : ''}を手に入れた！`);
  // 貴重な装備のまれなドロップ (D-RARE-GEAR-001)。
  const gearName = (id: string) => withCharacterNames(EQUIPMENT_BY_ID[id]?.name ?? id);
  for (const id of awarded.gearDrops ?? []) resultLines.push(`なんと！ ${gearName(id)}を手に入れた！`);
  for (const id of awarded.gearDropsLost ?? []) resultLines.push(`もちものがいっぱいで、${gearName(id)}を持ちかえれなかった…`);
  // 落とした物は 1 行にまとめる (1 品 1 行だと、送る回数が品の数だけ増える)。
  if (lostCounts.size) resultLines.push(`${[...lostCounts].map(([id, n]) => `${nameOf(id)}${n > 1 ? ` ×${n}` : ''}`).join('、')}を落としてしまった…`);
  // 敵に逃げられた: 悔しさを一言で残す (無言でマップへ戻さない)。
  if (outcome === 'monster-fled') resultLines.push('相手に逃げられてしまった…');
  // レベルアップは**最後**に出す。DQ は「経験値 → アイテム → レベルアップ」の順で、
  // レベルアップが締めになる。負けでも僅かな XP で上がりうるので、その場合は
  // 「たおれてしまった…」の後 = 「力がみなぎった直後に倒れる」順序を避ける。
  if (awarded.leveledUp) {
    const lv = awarded.leveledUp;
    resultLines.push(`レベルが${lv.to}に上がった！`);
    // **上がった数値は 1 行にまとめる**。1 ステータス 1 行にすると 7 行になり、メッセージ窓は
    // 実測 5 行しか見えないので、**肝心の「おぼえた!」「きずが いえた!」が窓の外へ
    // 押し出されて誰も読めない** (タップ 1 回でマップに戻るので二度と読めない)。
    // 数値は全部出しつつ、窓に収める。
    const gains = lv.gains ?? [];
    if (gains.length) resultLines.push(gains.map((g) => `${g.label}+${g.delta}`).join('　'));
    // 覚えたとくぎ。気づかないと使われないので必ず出す。
    for (const name of lv.learned ?? []) resultLines.push(`${name}を覚えた！`);
    resultLines.push('傷がすっかり癒えた！');
  }
  // 仲間のレベルアップ (D-PARTY-002 §11)。上がった仲間は全快している。
  for (const a of awarded.allyLeveledUp ?? []) resultLines.push(`${a.name}のレベルが${a.to}に上がった！`);
  // きずなの ♥ が増えたときだけ 1 行 (毎回の +1 は出さない。D-PARTY-004)。
  resultLines.push(...bondUpLines(awarded.allyBondUp));
  return resultLines;
}
