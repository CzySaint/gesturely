import type { Handedness, TrackedFrame } from "./normalizeLandmarks";

export interface Motion {
  /** Fastest wrist speed, in palm lengths per second */
  wrist: number;
  /** Average speed of all hand points, in palm lengths per second. Includes finger movement. */
  energy: number;
}

const STILL: Motion = { wrist: 0, energy: 0 };
/** Frames further apart than this are not compared */
const MAX_GAP_MS = 500;

/** Measures hand speed between consecutive frames, independent of hand size and frame shape. */
export class MotionMeter {
  private previous: TrackedFrame | null = null;

  reset(): void {
    this.previous = null;
  }

  update(frame: TrackedFrame): Motion {
    const before = this.previous;
    this.previous = frame;
    const elapsedMs = before ? frame.timestampMs - before.timestampMs : 0;
    if (!before || elapsedMs <= 0 || elapsedMs > MAX_GAP_MS) return STILL;

    let { wrist, energy } = STILL;
    for (const hand of frame.hands) {
      const match = handOf(before, hand.handedness);
      if (!match) continue;
      const aspect = frame.width / frame.height;
      const distance = (a: number, b: number, from = match.landmarks, to = hand.landmarks) =>
        Math.hypot((to[a].x - from[b].x) * aspect, to[a].y - from[b].y);
      const palm = Math.max(distance(0, 9, hand.landmarks), 1e-6);
      const speed = 1000 / (elapsedMs * palm);
      const total = hand.landmarks.reduce((sum, _, i) => sum + distance(i, i), 0);
      if (!Number.isFinite(total * speed)) continue; // a broken point
      wrist = Math.max(wrist, distance(0, 0) * speed);
      energy = Math.max(energy, (total / hand.landmarks.length) * speed);
    }
    return { wrist, energy };
  }
}

const handOf = (frame: TrackedFrame, handedness: Handedness) =>
  frame.hands.find((hand) => hand.handedness === handedness);
