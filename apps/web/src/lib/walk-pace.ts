/**
 * 押したまま歩くときの歩調 (仮想スティックと矢印キーで共通。#1066)。
 *
 * 方向が決まった瞬間に 1 歩 → そこから WALK_STEP_INTERVAL_MS ごとに 1 歩。
 * 方向を変えたら周期を張り直し、即時の 1 歩にも最小間隔を課す (斜め付近の
 * ジッタやキーの押し替えで「連歩バースト」にならないように)。
 * 入力側は方向の変化だけを伝える (キーの連打 = OS のキーリピートは渡さない)。
 */

export type WalkDir = 'up' | 'down' | 'left' | 'right';

/** 連続歩行の間隔 (十字キー時代の HOLD_REPEAT_INTERVAL と同じ体感)。 */
export const WALK_STEP_INTERVAL_MS = 170;
/** 即時歩行 (方向転換時) の最小間隔。 */
const MIN_STEP_GAP_MS = Math.floor(WALK_STEP_INTERVAL_MS / 2);

export interface WalkPacer {
  /** いま押している方向 (null = 入力なし。周期は止める)。同じ方向なら何もしない。
   *  fromRest = 何も押していない状態からの新しい押下 (キーを 1 つ押した)。最小間隔を待たずに 1 歩。 */
  setDir(dir: WalkDir | null, fromRest?: boolean): void;
  /** 止める (離した・窓から外れた・unmount)。 */
  stop(): void;
  readonly dir: WalkDir | null;
}

export function createWalkPacer(onStep: (dir: WalkDir) => void): WalkPacer {
  let dir: WalkDir | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let lastStepAt = -Infinity;
  const clear = () => { if (timer) { clearInterval(timer); timer = null; } };
  const step = (d: WalkDir) => { lastStepAt = Date.now(); onStep(d); };
  return {
    get dir() { return dir; },
    setDir(next, fromRest = false) {
      if (next === dir) return;
      dir = next;
      clear();
      if (!next) return;
      if (fromRest || Date.now() - lastStepAt >= MIN_STEP_GAP_MS) step(next);
      timer = setInterval(() => { if (dir) step(dir); }, WALK_STEP_INTERVAL_MS);
    },
    stop() { clear(); dir = null; },
  };
}
