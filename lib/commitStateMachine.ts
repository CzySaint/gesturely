export interface CommitConfig {
  /** Minimum confidence, from the model card. Never hardcode this: it is calibrated per model. */
  threshold: number;
  /** How long a letter must hold still before it is typed */
  dwellMs: number;
  /** How long a letter must be gone before the same letter can be typed again */
  releaseMs: number;
  /** Wrist speed (palm lengths per second) that counts as moving */
  moveSpeed: number;
  /** Wrist speed below which the hand has settled again */
  settleSpeed: number;
}

/** Starting points, to be tuned on real signing. The threshold has no default on purpose. */
export const DEFAULT_COMMIT_TIMING: Omit<CommitConfig, "threshold"> = {
  dwellMs: 300,
  releaseMs: 150,
  moveSpeed: 1.5,
  settleSpeed: 0.6,
};

export type CommitState =
  /** No confident letter */
  | "idle"
  /** A new letter is being held, not typed yet */
  | "candidate"
  /** The letter was typed; holding it longer does nothing */
  | "held"
  /** The hand moved after typing, so the same letter may be typed again */
  | "rearmed";

export interface CommitInput {
  label: string | null;
  confidence: number;
  /** Wrist speed in palm lengths per second */
  wristSpeed: number;
  timestampMs: number;
}

export interface CommitUpdate {
  state: CommitState;
  committed: string | null;
  /** 0..1 progress of the current hold */
  progress: number;
}

const MAX_GAP_MS = 1000;

/**
 * Turns per-frame letter predictions into typed letters.
 *
 * A held letter is typed once. To type it again (HELLO), the signer either releases it
 * (hand away or a transition for releaseMs) or bounces/slides the hand, which is how
 * double letters are usually fingerspelled, and then holds still again.
 */
export class CommitStateMachine {
  private held: string | null = null;
  private bounced = false;
  private candidate: string | null = null;
  private candidateSinceMs = 0;
  private lostSinceMs: number | null = null;
  private lastMs: number | null = null;

  constructor(private readonly config: CommitConfig) {}

  reset(): void {
    this.held = null;
    this.bounced = false;
    this.candidate = null;
    this.lostSinceMs = null;
    this.lastMs = null;
  }

  update({ label, confidence, wristSpeed, timestampMs }: CommitInput): CommitUpdate {
    const { threshold, dwellMs, releaseMs, moveSpeed, settleSpeed } = this.config;
    if (this.lastMs !== null && timestampMs - this.lastMs > MAX_GAP_MS) this.reset();
    this.lastMs = timestampMs;

    if (!label || confidence < threshold) {
      this.candidate = null;
      this.lostSinceMs ??= timestampMs;
      // Short dropouts are jitter, not a release.
      if (timestampMs - this.lostSinceMs >= releaseMs) this.held = null;
      return { state: this.held ? "held" : "idle", committed: null, progress: 0 };
    }
    this.lostSinceMs = null;

    if (label === this.held) {
      if (wristSpeed > moveSpeed) this.bounced = true;
      if (!this.bounced || wristSpeed > settleSpeed) {
        this.candidate = null;
        return { state: this.bounced ? "rearmed" : "held", committed: null, progress: 0 };
      }
    }

    // A hand in motion is between letters, so the hold starts once it slows down.
    if (label !== this.candidate || wristSpeed > moveSpeed) {
      this.candidate = label;
      this.candidateSinceMs = timestampMs;
    }
    const progress = Math.min(1, (timestampMs - this.candidateSinceMs) / dwellMs);
    if (progress < 1) return { state: "candidate", committed: null, progress };

    this.held = label;
    this.bounced = false;
    this.candidate = null;
    return { state: "held", committed: label, progress: 1 };
  }
}
