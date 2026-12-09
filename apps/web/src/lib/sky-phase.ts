/**
 * PC の背景の空 (D-OG-DECK-001)。端末のローカル時刻から朝・昼・夕方・夜を選ぶ。
 *
 * 切り替わりの時刻の前後 BLEND_MINUTES 分は 2 つの空を混ぜる (重みの合計は常に 1)。
 * 背景 (components/deck-sky.tsx) は重みを各時間帯の層の opacity にし、
 * いちばん重い時間帯を data-sky-phase にして雲と地面の色味を切り替える。
 */
import { useEffect, useState } from 'react';

export type SkyPhase = 'morning' | 'day' | 'evening' | 'night';
export type SkyWeights = Record<SkyPhase, number>;

/** 各時間帯の始まり (0 時からの分)。この順に巡る。 */
const PHASE_STARTS: ReadonlyArray<readonly [SkyPhase, number]> = [
  ['morning', 5 * 60],
  ['day', 9 * 60],
  ['evening', 16 * 60 + 30],
  ['night', 19 * 60],
];
const BLEND_MINUTES = 30;
const DAY_MINUTES = 24 * 60;

/** 時刻 → 各時間帯の重み。境目の前後 30 分は前後の空を直線的に混ぜる。 */
export function skyWeightsAt(date: Date): SkyWeights {
  const minute = date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60;
  const weights: SkyWeights = { morning: 0, day: 0, evening: 0, night: 0 };
  for (let i = 0; i < PHASE_STARTS.length; i++) {
    const [next, start] = PHASE_STARTS[i]!;
    const prev = PHASE_STARTS[(i + PHASE_STARTS.length - 1) % PHASE_STARTS.length]![0];
    // 日付をまたぐ差も -12h..12h に収める
    const diff = ((minute - start + DAY_MINUTES * 1.5) % DAY_MINUTES) - DAY_MINUTES / 2;
    if (Math.abs(diff) < BLEND_MINUTES) {
      const t = (diff + BLEND_MINUTES) / (2 * BLEND_MINUTES);
      weights[prev] = 1 - t;
      weights[next] = t;
      return weights;
    }
  }
  weights[skyPhaseAt(date)] = 1;
  return weights;
}

/** 時刻 → 時間帯 (境目ちょうどで切り替わる)。 */
export function skyPhaseAt(date: Date): SkyPhase {
  const minute = date.getHours() * 60 + date.getMinutes();
  let phase: SkyPhase = PHASE_STARTS[PHASE_STARTS.length - 1]![0];
  for (const [p, start] of PHASE_STARTS) if (minute >= start) phase = p;
  return phase;
}

/** 開きっぱなしでも空が変わるよう、この間隔で時刻を見直す (タイマーは 1 つだけ)。 */
const RECHECK_MS = 3 * 60 * 1000;

export function useSkyWeights(): SkyWeights {
  const [weights, setWeights] = useState(() => skyWeightsAt(new Date()));
  useEffect(() => {
    const id = setInterval(() => setWeights(skyWeightsAt(new Date())), RECHECK_MS);
    return () => clearInterval(id);
  }, []);
  return weights;
}

/** 重みがいちばん大きい時間帯 (雲・地面の色味に使う)。 */
export function dominantSkyPhase(weights: SkyWeights): SkyPhase {
  return (Object.keys(weights) as SkyPhase[]).reduce((a, b) => (weights[b] > weights[a] ? b : a));
}
