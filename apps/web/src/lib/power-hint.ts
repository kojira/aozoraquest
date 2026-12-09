/**
 * パワーが少ないときの ひとこと (D-EARLY-003)。文は会話データ (`power.low`・`power.empty`) が持つ。
 * 主人公の力は「ことばの ちから」なので、物語のことばで ほのめかす (投稿で たまる、と言いきらない)。
 * パワーのきまり (1 戦 1・0 だと報酬なし) は変えない。データが無ければ何も出さない。
 */
import { POWER_LOW_HINT_AT, parseNpcLine, sceneLines, withCharacterNames, type DialogueSceneId } from '@aozoraquest/core';

/** 場面の行を 1 つの文に (名前の差し込みを展開)。 */
function sceneText(id: DialogueSceneId): string[] {
  return sceneLines(id).map((l) => withCharacterNames(parseNpcLine(l.text).text));
}

/** 町を出てフィールドに出たとき。パワーが POWER_LOW_HINT_AT 以下なら ひとこと (無ければ null)。 */
export function leavingTownPowerHint(power: number | null | undefined): string | null {
  if (power === null || power === undefined || power > POWER_LOW_HINT_AT) return null;
  const lines = sceneText('power.low');
  return lines.length ? lines.join('') : null;
}

/** パワー 0 で勝って何も得られなかったときの結果の行 (無ければ空)。 */
export function emptyPowerResultLines(): string[] {
  return sceneText('power.empty');
}
