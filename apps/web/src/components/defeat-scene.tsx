import { useEffect } from 'react';
import { DialogueWindow } from './dialogue-window';
import type { DefeatStage } from '@/lib/use-world-battle';

/** styles/defeat-scene.css の時間と一致させる。暗くなりきった真っ黒を少し見せてから進む。 */
const DARK_MS = 900;
const LIGHT_MS = 700;

/**
 * 負けた場面 (D-DEFEAT-001): 戦闘の画面が暗くなる → 運ばれた先の地図が明るくなる → 地図の窓で説明。
 * 街の出入りの白い光 (door-fade) とも、敵が出る渦 (encounter-wipe) とも別の演出。
 * 段を進めるのは useWorldBattle の onDefeatStep (いまの段を渡すので、二重に呼んでも 1 段しか進まない)。
 */
export function DefeatScene({ stage, lines, onStep }: {
  stage: DefeatStage;
  lines: readonly string[];
  onStep: (from: DefeatStage) => void;
}) {
  useEffect(() => {
    if (stage !== 'dark' && stage !== 'light') return;
    const t = setTimeout(() => onStep(stage), stage === 'dark' ? DARK_MS : LIGHT_MS);
    return () => clearTimeout(t);
  }, [stage, onStep]);
  // 幕は段ごとに作り直す (key)。同じ要素を使い回すと、終わったアニメーションが再生されず、地図が一瞬で出る。
  const talking = stage === 'black' || stage === 'talk';
  return (
    <>
      {stage !== 'talk' && <div key={stage} data-defeat-scene={stage} aria-hidden className={`defeat-scene defeat-scene-${stage}`} />}
      {talking && <DialogueWindow anchor="map" lines={lines.map((text) => ({ text }))} onDone={() => onStep(stage)} />}
    </>
  );
}
