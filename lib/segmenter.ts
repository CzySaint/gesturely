import type { Motion } from "./motion";

export interface SegmenterConfig {
  /** Hand speed (palm lengths per second) that starts a sign */
  startEnergy: number;
  /** Hand speed below which the signer counts as pausing */
  stopEnergy: number;
  /** Pause length that ends a sign */
  pauseMs: number;
  /** Shorter segments are discarded as twitches */
  minMs: number;
  /** Longer segments are cut here */
  maxMs: number;
}

/** Starting points, to be tuned on real signing. */
export const DEFAULT_SEGMENTER: SegmenterConfig = {
  startEnergy: 1.2,
  stopEnergy: 0.5,
  pauseMs: 350,
  minMs: 250,
  maxMs: 4000,
};

interface Timed {
  frame: { timestampMs: number };
}

/** A longer silence means the camera or tab was paused, so the two sides are not one sign */
const MAX_GAP_MS = 1000;

const timeOf = (item: Timed) => item.frame.timestampMs;

/**
 * Splits a stream of frames into single signs using hand movement and pauses. A sign
 * starts when the hands move and ends when they pause or leave the frame. Signing can
 * also be started and stopped by hand.
 */
export class SignSegmenter<T extends Timed> {
  private frames: T[] = [];
  private active = false;
  private manual = false;
  private quietSinceMs: number | null = null;
  private lastMs: number | null = null;

  constructor(private readonly config: SegmenterConfig = DEFAULT_SEGMENTER) {}

  get recording(): boolean {
    return this.active;
  }

  get length(): number {
    return this.frames.length;
  }

  reset(): void {
    this.frames = [];
    this.active = false;
    this.manual = false;
    this.quietSinceMs = null;
    this.lastMs = null;
  }

  /** Starts a segment that only stop() (or maxMs) ends. */
  start(): void {
    this.reset();
    this.active = true;
    this.manual = true;
  }

  /** Ends the current segment and returns it, or null if it was too short. */
  stop(): T[] | null {
    const frames = this.frames;
    this.reset();
    const durationMs = frames.length ? timeOf(frames[frames.length - 1]) - timeOf(frames[0]) : 0;
    return durationMs >= this.config.minMs ? frames : null;
  }

  /** Adds a frame. Returns a finished segment when this frame ends one. */
  push(frame: T, handsVisible: boolean, { energy }: Motion): T[] | null {
    const now = timeOf(frame);
    if (!this.manual && this.lastMs !== null && now - this.lastMs > MAX_GAP_MS) this.reset();
    this.lastMs = now;
    if (!this.active) {
      if (!handsVisible || energy < this.config.startEnergy) return null;
      this.active = true;
    }
    if (handsVisible) this.frames.push(frame);
    if (now - timeOf(this.frames[0] ?? frame) >= this.config.maxMs) return this.stop();
    if (this.manual) return null;

    const quiet = !handsVisible || energy < this.config.stopEnergy;
    this.quietSinceMs = quiet ? (this.quietSinceMs ?? now) : null;
    if (this.quietSinceMs === null || now - this.quietSinceMs < this.config.pauseMs) {
      return null;
    }
    // Keep the start of the pause (the final handshape) but drop the idle tail.
    const cutoffMs = this.quietSinceMs + this.config.pauseMs / 3;
    this.frames = this.frames.filter((kept) => timeOf(kept) <= cutoffMs);
    return this.stop();
  }
}
