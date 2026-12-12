import { useCallback, useRef, useState } from 'react';
import type { DialogueChoice } from '@/lib/dialogue';
import { downedBeforeBattleLine } from '@/lib/party-lines';

/** 確かめている段 (line を出し、すすむ で proceed)。 */
export interface BattleConfirmStep { line: string; proceed: () => void }

/**
 * ストーリーの戦い (中ボスなど) の前の確かめ (D-DEVPLAY-BUGS-002 L-08)。宿では倒れた仲間は起きないので、
 * 倒れた仲間がいるときだけ「〇〇がたおれたままだ。このまま進む？」を出す。画面だけで、始めるかはこれまでどおりサーバーが決める。
 * ask は確かめを出したら true (呼び出し側は進まない)。倒れた仲間がいなければ false (そのまま進む)。
 */
/** onCancel: やめる を選んだとき (押しっぱなしのキーで すぐ また聞かないよう、新しい方向を待たせる)。 */
export function useBattleConfirm(onCancel?: () => void) {
  const [step, setStepState] = useState<BattleConfirmStep | null>(null);
  // 入力ガードは再描画を待たずに読む (use-inn-talk と同じ作法)。
  const stepRef = useRef<BattleConfirmStep | null>(null);
  const setStep = useCallback((next: BattleConfirmStep | null) => { stepRef.current = next; setStepState(next); }, []);
  const ask = useCallback((downed: readonly string[], proceed: () => void): boolean => {
    const line = downedBeforeBattleLine(downed);
    if (!line) return false;
    setStep({ line, proceed });
    return true;
  }, [setStep]);
  const close = useCallback((which: BattleConfirmStep) => { if (stepRef.current === which) setStep(null); }, [setStep]);
  const choices: DialogueChoice[] | undefined = step ? [
    { label: 'すすむ', onSelect: () => { setStep(null); step.proceed(); } },
    { label: 'やめる', onSelect: () => { setStep(null); onCancel?.(); } },
  ] : undefined;
  return { step, stepRef, ask, close, choices };
}
