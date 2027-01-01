/**
 * 歩く 1 歩をサーバーに送る列 (D-MOVE-PERF-001)。
 *
 * 画面は 1 歩ごとにすぐ進め (楽観描画)、サーバーには**順番どおり 1 本ずつ**送る
 * (位置トークンは前の返事でつながるので、並べて送れない)。返事を待たずに次の 1 歩を
 * 受け付けるので、返事が歩調 (170ms) より遅くても歩きは止まらない。
 *
 * - ふつうの 1 歩の返事 (思ったマスに着いた・何も起きない) は、トークンを進めるだけ。
 * - それ以外 (遭遇・街・扉・思ったマスと違う) が返ったら、**その 1 歩で止める**: まだ送っていない
 *   後ろの歩きは捨て、`onSettled` が画面をサーバーの位置に合わせる。
 * - 失敗したら全部捨てて、最後にサーバーが認めた位置へ戻す (`onFailed`)。
 * 位置と遭遇を決めるのは今までどおりサーバー。ここは送る順番と待ち方だけを持つ。
 */
import { WORLD_MAP_ID, casinoSpotAt, fieldMonsterAt, innAt, interiorShopAt, shrineAt, terrainAt } from '@aozoraquest/core';
import type { ServerMoveResult } from '@/lib/world-server';

export interface WalkPosition { x: number; y: number; mapId?: string | undefined }

export interface WalkStep {
  dx: number;
  dy: number;
  /** 画面で先に進めた先。返事がここと違えば止める。 */
  to: WalkPosition;
  /** 扉・ゲート・街など、返事で何かが起きるマス。返事が来るまで次の 1 歩を受け付けない。 */
  barrier: boolean;
}

export interface WalkQueueIo {
  send: (step: WalkStep, token: string | undefined) => Promise<ServerMoveResult>;
  getToken: () => string | undefined;
  setToken: (token: string) => void;
  /** 列が動いている間 true (ほかのサーバー操作が古いトークンを使わないように)。 */
  setBusy: (busy: boolean) => void;
  /** 列の最後の 1 歩か、止める 1 歩の返事。画面をサーバーの返事に合わせる。 */
  onSettled: (res: ServerMoveResult) => void;
  /** ふつうの 1 歩の返事で、まだ後ろに歩きが残っているとき。 */
  onPassed?: (res: ServerMoveResult) => void;
  /** 送れなかった。`confirmed` は最後にサーバーが認めた位置。 */
  onFailed: (error: unknown, confirmed: WalkPosition) => void;
}

/** 返事を待たずに先に進める歩数の上限 (歩調 170ms で約 1.4 秒ぶん)。返事は 1 本ずつなので、返事が歩調より
 *  ずっと遅いと列は伸びる。上限で、遭遇の 1 歩へ戻されるときの距離を抑える。 */
export const MAX_UNCONFIRMED_STEPS = 8;

/** 返事が「ふつうの 1 歩」か (思ったマスに着き、遭遇・街・回復・扉・位置の合わせ直しが無い)。 */
export function isPlainStep(res: ServerMoveResult, step: WalkStep): boolean {
  return res.x === step.to.x && res.y === step.to.y && (res.mapId ?? undefined) === (step.to.mapId ?? undefined)
    && !res.encounter && !res.encounterFailed && !res.townArrival && !res.healed && !res.resynced;
}

/** 返事で何かが起きると分かっているマス (街・置かれた敵・店・宿・ほこら・カジノ)。
 *  ここへの 1 歩は、返事が来るまで次の歩きを受け付けない (扉とゲートは呼び出し側が足す)。 */
export function stepTriggersServerEvent(mapId: string | undefined, x: number, y: number): boolean {
  const m = mapId ?? WORLD_MAP_ID;
  if (m === WORLD_MAP_ID && terrainAt(x, y) === 'town') return true;
  return !!(fieldMonsterAt(m, x, y) || interiorShopAt(m, x, y) || innAt(m, x, y) || shrineAt(m, x, y) || casinoSpotAt(m, x, y));
}

export class WalkQueue {
  private steps: WalkStep[] = [];
  private confirmed: WalkPosition = { x: 0, y: 0 };
  private io: WalkQueueIo | null = null;
  private running = false;

  /** 送り終えていない歩きがあるか。 */
  get active(): boolean {
    return this.steps.length > 0;
  }

  /** 次の 1 歩を受け付けられるか (上限まで先に進んでいない・扉などの返事を待っていない)。 */
  canAccept(): boolean {
    return this.steps.length < MAX_UNCONFIRMED_STEPS && !this.steps.some((s) => s.barrier);
  }

  /** 1 歩を列に足す。`from` は列が空のときの、サーバーが認めている今の位置。 */
  push(step: WalkStep, from: WalkPosition, io: WalkQueueIo): void {
    if (!this.active) this.confirmed = { ...from };
    this.io = io;
    this.steps.push(step);
    io.setBusy(true);
    if (!this.running) void this.run();
  }

  private async run(): Promise<void> {
    this.running = true;
    while (this.steps.length > 0) {
      const step = this.steps[0]!;
      const io = this.io!;
      let res: ServerMoveResult;
      try {
        res = await io.send(step, io.getToken());
      } catch (e) {
        this.steps = [];
        this.running = false;
        io.setBusy(false);
        io.onFailed(e, this.confirmed);
        return;
      }
      io.setToken(res.token);
      this.confirmed = { x: res.x, y: res.y, ...(res.mapId ? { mapId: res.mapId } : {}) };
      this.steps.shift();
      const plain = isPlainStep(res, step);
      if (plain && this.steps.length > 0) {
        this.io!.onPassed?.(res);
        continue;
      }
      // 止める 1 歩: まだ送っていない後ろの歩きは捨てる (サーバーはそれを見ていない)。
      this.steps = [];
      this.running = false;
      this.io!.onSettled(res);
      this.io!.setBusy(false);
      return;
    }
    this.running = false;
  }
}
