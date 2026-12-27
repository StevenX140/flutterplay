import type { Landmark, Point } from '../types';

export const WRIST = 0;
export const THUMB_TIP = 4;
export const INDEX_MCP = 5;
export const INDEX_TIP = 8;
export const MIDDLE_MCP = 9;
export const PINKY_MCP = 17;

/** Distance in units of video height, so x and y are comparable. */
const dist = (a: Point, b: Point, aspect: number) => Math.hypot((a.x - b.x) * aspect, a.y - b.y);

/**
 * Hand size as a fraction of video height. Palm length collapses when the hand
 * points at the camera and palm width when it turns side-on, so take whichever
 * is less foreshortened.
 */
export function handSize(lm: Landmark[], aspect: number): number {
  const length = dist(lm[WRIST], lm[MIDDLE_MCP], aspect);
  const width = dist(lm[INDEX_MCP], lm[PINKY_MCP], aspect) * 1.35;
  return Math.max(length, width, 1e-4);
}

/** Thumb-to-index gap relative to hand size: independent of distance to the camera. */
export function pinchRatio(lm: Landmark[], aspect: number): number {
  return dist(lm[THUMB_TIP], lm[INDEX_TIP], aspect) / handSize(lm, aspect);
}

export interface PinchOptions {
  enter: number;
  exit: number;
  enterHoldMs: number;
  exitHoldMs: number;
  lostGraceMs: number;
}

/** Pinch state with hysteresis, a short dwell in each direction, and dropout tolerance. */
export class PinchDetector {
  pinching = false;
  private crossedAt: number | null = null;
  private seenAt = -Infinity;

  constructor(private readonly options: PinchOptions) {}

  /** Pass null when no hand is visible. */
  update(ratio: number | null, now: number): boolean {
    const o = this.options;
    if (ratio === null) {
      this.crossedAt = null;
      if (now - this.seenAt > o.lostGraceMs) this.pinching = false;
      return this.pinching;
    }
    this.seenAt = now;
    const crossed = this.pinching ? ratio > o.exit : ratio < o.enter;
    if (!crossed) {
      this.crossedAt = null;
      return this.pinching;
    }
    this.crossedAt ??= now;
    if (now - this.crossedAt >= (this.pinching ? o.exitHoldMs : o.enterHoldMs)) {
      this.pinching = !this.pinching;
      this.crossedAt = null;
    }
    return this.pinching;
  }

  reset() {
    this.pinching = false;
    this.crossedAt = null;
    this.seenAt = -Infinity;
  }
}

/** One Euro filter: steady when the hand is still, responsive when it moves. */
export class OneEuro {
  private value: number | null = null;
  private slope = 0;
  private time = 0;

  constructor(private readonly minCutoff = 1.6, private readonly beta = 6, private readonly slopeCutoff = 1) {}

  filter(x: number, nowMs: number): number {
    if (this.value === null) {
      this.time = nowMs;
      return (this.value = x);
    }
    const dt = Math.max((nowMs - this.time) / 1000, 1e-3);
    this.time = nowMs;
    const alpha = (cutoff: number) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
    this.slope += alpha(this.slopeCutoff) * ((x - this.value) / dt - this.slope);
    this.value += alpha(this.minCutoff + this.beta * Math.abs(this.slope)) * (x - this.value);
    return this.value;
  }

  reset() {
    this.value = null;
    this.slope = 0;
  }
}
