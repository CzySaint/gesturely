import { DEFAULT_COMMIT_TIMING, type CommitInput, type CommitUpdate } from "./commitStateMachine";

export interface VoteConfig {
  /** Confidence a frame needs before it may vote */
  threshold: number;
  /** How many of the last frames are looked at */
  window: number;
  /** How many of them must agree before a letter is typed */
  needed: number;
}

/** Starting points for the experimental letters. Nobody has measured how well they work on live signing. */
export const DEFAULT_VOTE: VoteConfig = { threshold: 0.82, window: 7, needed: 5 };
export const VOTE_LIMITS = {
  threshold: { min: 0.5, max: 0.99, step: 0.01 },
  needed: { min: 3, max: 9, step: 1 },
  window: { min: 5, max: 15, step: 1 },
} as const;

const clamp = (value: unknown, { min, max }: { min: number; max: number }, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

/** Any saved or typed settings, made safe: in range, and never asking for more votes than frames. */
export function checkVote(settings: Partial<VoteConfig> | null | undefined): VoteConfig {
  const needed = Math.round(clamp(settings?.needed, VOTE_LIMITS.needed, DEFAULT_VOTE.needed));
  const window = Math.round(clamp(settings?.window, VOTE_LIMITS.window, DEFAULT_VOTE.window));
  return { threshold: clamp(settings?.threshold, VOTE_LIMITS.threshold, DEFAULT_VOTE.threshold), needed, window: Math.max(window, needed) };
}

const KEY = "gesturely.letter-vote";
export function loadVote(): VoteConfig {
  try {
    return checkVote(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    return DEFAULT_VOTE;
  }
}
export function saveVote(settings: VoteConfig): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Private browsing: the settings last until the page closes.
  }
}

export interface VoteUpdate extends CommitUpdate {
  /** What each recent frame voted for, oldest first. null is a frame that was not sure enough. */
  votes: (string | null)[];
}

const { releaseMs, moveSpeed, settleSpeed } = DEFAULT_COMMIT_TIMING;
const MAX_GAP_MS = 1000;

/**
 * Types a letter once enough recent frames agree on it. Used for a model whose single answers are
 * not reliable enough on their own.
 *
 * A held letter is typed once. To type it again, the signer moves the hand and settles, or takes
 * the letter away for releaseMs. A few wrong frames in between are not a release.
 */
export class LetterVoter {
  private votes: (string | null)[] = [];
  private held: string | null = null;
  private heldSeenMs = 0;
  private rearmed = false;
  private settling = false;
  private lastMs: number | null = null;

  constructor(private config: VoteConfig) {}

  /** New settings take effect at once and throw away votes cast under the old ones. */
  configure(config: VoteConfig): void {
    this.config = config;
    this.votes = [];
  }

  reset(): void {
    this.votes = [];
    this.held = null;
    this.rearmed = false;
    this.settling = false;
    this.lastMs = null;
  }

  /** Treats a handshape as typed already, so the end of a J is not read as an I. */
  hold(label: string, timestampMs: number): void {
    this.votes = [];
    this.held = label;
    this.heldSeenMs = timestampMs;
    this.rearmed = false;
  }

  update({ label, confidence, wristSpeed, timestampMs }: CommitInput): VoteUpdate {
    const { threshold, window, needed } = this.config;
    if (this.lastMs !== null && timestampMs - this.lastMs > MAX_GAP_MS) this.reset();
    this.lastMs = timestampMs;

    const vote = label && confidence >= threshold ? label : null;
    if (vote !== null && vote === this.held) this.heldSeenMs = timestampMs;
    if (this.held && timestampMs - this.heldSeenMs >= releaseMs) {
      this.held = null;
      this.rearmed = false;
    }

    // A hand on its way to the next letter passes through other shapes, so those frames do not vote.
    if (wristSpeed > moveSpeed) {
      this.settling = true;
      this.votes = [];
      if (this.held) this.rearmed = true;
    }
    if (this.settling && wristSpeed > settleSpeed) return this.report(null);
    this.settling = false;

    this.votes = [...this.votes, vote].slice(-window);
    const agreed = (name: string) => this.votes.filter((other) => other === name).length;
    const leader = vote ?? null;
    if (!leader || agreed(leader) < needed || (leader === this.held && !this.rearmed)) return this.report(null);

    this.held = leader;
    this.heldSeenMs = timestampMs;
    this.rearmed = false;
    return this.report(leader);
  }

  private report(committed: string | null): VoteUpdate {
    const counts = new Map<string, number>();
    for (const vote of this.votes) if (vote !== null) counts.set(vote, (counts.get(vote) ?? 0) + 1);
    if (this.held && !this.rearmed) counts.delete(this.held);
    const progress = committed ? 1 : Math.min(1, Math.max(0, ...counts.values()) / this.config.needed);
    const state = committed || (this.held && !this.rearmed && progress === 0) ? "held" : this.rearmed && progress === 0 ? "rearmed" : progress > 0 ? "candidate" : "idle";
    return { state, committed, progress, votes: this.votes };
  }
}
