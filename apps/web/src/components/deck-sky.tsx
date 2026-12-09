import { dominantSkyPhase, useSkyWeights, type SkyPhase } from '@/lib/sky-phase';

const PHASES: readonly SkyPhase[] = ['morning', 'day', 'evening', 'night'];

/**
 * PC の背景 (D-OG-DECK-001): 時刻で変わる空 + 流れる雲 + 下にあおぞらワールドの地図の景色。
 * 見た目は styles/deck-sky.css。スマホ (767px 以下) では出さない。
 */
export function DeckSky() {
  const weights = useSkyWeights();
  return (
    <div className="deck-sky" aria-hidden="true" data-sky-phase={dominantSkyPhase(weights)}>
      {PHASES.map((phase) => (
        <div key={phase} className={`deck-sky-phase deck-sky-${phase}`} style={{ opacity: weights[phase] }} />
      ))}
      <div className="deck-sky-clouds deck-sky-clouds-far" />
      <div className="deck-sky-clouds deck-sky-clouds-near" />
      <div className="deck-sky-land" />
    </div>
  );
}
