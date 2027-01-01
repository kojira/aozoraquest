import type { TurnEvent, TurnFx } from '@aozoraquest/core';
import { splitBattleLine } from '@/lib/battle-message-lines';
import { fxLookOf, type FxLook } from './looks';

/** その行で出すエフェクト。cast = 技を出す (力が集まり、飛んでいく)、hit = 当たる。 */
export interface LineFx { stage: 'cast' | 'hit'; look: FxLook; to: TurnFx['to']; by?: TurnFx['to']; magic: boolean }

const sameCast = (a: TurnFx | undefined, b: TurnFx): boolean =>
  !!a && a.skill === b.skill && a.by?.side === b.by?.side && a.by?.i === b.by?.i && (!!b.skill || (a.kind === b.kind && a.element === b.element));

/**
 * battleMessageLines と同じ並びで、各行のエフェクトを返す。「〜の火炎!」の行で出し、「〜にNのダメージ」の行で当たる。
 * 全体の技・連続攻撃は、出すところを最初の 1 回だけにして、当たるところを行ごとに出す。外れた行には出さない。
 */
export function battleLineFx(events: readonly TurnEvent[]): Array<LineFx | null> {
  let prev: TurnFx | undefined;
  return events.flatMap((e): Array<LineFx | null> => {
    const n = splitBattleLine(e.text).length;
    const fx = e.fx;
    const first = !!fx && !sameCast(prev, fx);
    prev = fx ?? prev; // 「弱点を突いた!」・とげ・反撃など、間の行では切らない
    if (!fx) return Array<null>(n).fill(null);
    // 会心は、当たるところだけ 1 段はでに (出すところで先に分からないように)。
    const base = fxLookOf(fx);
    const crit: FxLook = e.text.includes('会心の一撃') && base.tier < 3 ? { ...base, tier: (base.tier + 1) as 2 | 3 } : base;
    const at = (stage: LineFx['stage']): LineFx => ({ stage, look: stage === 'hit' ? crit : base, to: fx.to, ...(fx.by ? { by: fx.by } : {}), magic: fx.kind !== 'damage' && fx.kind !== 'recoil' });
    const hit = fx.miss ? null : at('hit');
    if (n === 1) return [fx.cast ? at('cast') : hit];
    return [first ? at('cast') : null, hit];
  });
}
