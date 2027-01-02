import config from "../config/landmark-config.json";
import { DEFAULT_COMMIT_TIMING, type CommitState } from "./commitStateMachine";
import type { Word } from "./composer";
import { aspectLabel } from "./format";
import type { Motion } from "./motion";
import { HAND_LANDMARK_COUNT, type Language, type LandmarkPoint, type NormalizedFrame } from "./normalizeLandmarks";
import { UNAVAILABLE, type PredictionCandidate } from "./predictor";
import { DEFAULT_SEGMENTER } from "./segmenter";
import { maskRequest } from "./translate";
import type { TranslateRequest } from "./translateContract";
import type { StageName, TrackerPacket, TrackerTelemetry } from "./tracking";
import type { GestureTracker } from "./useGestureTracker";
import type { Recognizer } from "./useRecognizer";

/** What the inspector reads. Pages put the latest objects in a ref, so reading costs them nothing. */
export interface InspectorSource {
  tracker: Pick<GestureTracker, "phase" | "stage" | "packet" | "telemetry" | "mode">;
  /** null on pages that only record */
  recognizer: Pick<Recognizer, "model" | "result" | "commit" | "segment" | "vote"> | null;
  motion: Motion;
  words: Word[];
  language: Language;
}

/** Five readings a second: quick enough to follow, slow enough not to slow down tracking. */
export const SAMPLE_MS = 200;
/** Ten seconds of signal */
export const HISTORY = 50;

export type HandsSeen = "None" | "Left" | "Right" | "Both";

export interface Signals {
  /** Wrist height in the picture, 0 at the bottom and 1 at the top */
  wristHeight: number | null;
  /** Wrist to middle knuckle, as a share of the picture's height */
  palm: number | null;
  /** Movement the recognizer acts on, in palm lengths per second */
  motion: number | null;
}

export interface Snapshot {
  /** Scripted frames must never look like measurements. */
  source: "camera" | "simulated" | "none";
  phase: GestureTracker["phase"];
  stage: StageName;
  telemetry: TrackerTelemetry;
  aspect: string | null;
  hands: HandsSeen;
  /** Usable points per visible hand, left first */
  handPoints: { hand: "Left" | "Right"; found: number; of: number }[];
  /** Full-body point set the sign model reads. null while only hands are tracked. */
  body: { name: string; filled: number; of: number } | null;
  signals: Signals;
  motionLimit: { value: number; meaning: string };
  model: { kind: "unused" | "none" | "locked" | "loading" | "error" | "letters" | "signs" | "taught"; label: string };
  candidates: PredictionCandidate[];
  /** Similarities from taught signs are not probabilities. */
  candidateKind: "confidence" | "similarity";
  inferenceMs: number | null;
  embedding: { size: number; norm: number } | null;
  threshold: number | null;
  commit: { phase: string; progress: number; guard: string } | null;
  /** Experimental letters only: the recent frame votes and how many must agree */
  votes: { cast: (string | null)[]; needed: number; window: number } | null;
  segment: { recording: boolean; frames: number } | null;
}

const finite = ({ x, y }: LandmarkPoint) => Number.isFinite(x) && Number.isFinite(y);

export function handsSeen({ slotPresent: [left, right] }: Pick<NormalizedFrame, "slotPresent">): HandsSeen {
  if (left && right) return "Both";
  return left ? "Left" : right ? "Right" : "None";
}

/** Counts points with data. A wrist is always the origin, so an all-zero wrist still counts for a visible hand. */
export function filledPoints(holistic: number[], slotPresent: [boolean, boolean]): number {
  let filled = 0;
  for (let i = 0; i < holistic.length; i += 3) {
    const point = i / 3;
    const wristOf = point === 0 ? 0 : point === HAND_LANDMARK_COUNT ? 1 : null;
    if (wristOf !== null ? slotPresent[wristOf] : holistic[i] !== 0 || holistic[i + 1] !== 0) filled += 1;
  }
  return filled;
}

const PHASES: Record<CommitState, string> = {
  idle: "Idle",
  candidate: "Holding",
  held: "Committed",
  rearmed: "Re-arming",
};

export function commitPhase(state: CommitState, handVisible: boolean): string {
  return state === "idle" && handVisible ? "Tracking" : PHASES[state];
}

export function guardStatus(state: CommitState): string {
  if (state === "held") return "On: bounce or release to repeat this letter";
  return state === "rearmed" ? "Released: hold still to repeat" : "Nothing held";
}

export function readSignals(packet: TrackerPacket | null, motion: number): Signals {
  const { normalized, frame } = packet ?? {};
  const hand = frame?.hands.find(({ handedness }) => handedness === normalized?.primaryHandedness);
  if (!normalized || !hand) return { wristHeight: null, palm: null, motion: null };
  return {
    wristHeight: 1 - hand.landmarks[config.hand.wristIndex].y,
    palm: normalized.palmLengths[0] ?? null,
    motion,
  };
}

/** Everything the inspector shows, taken from the running objects. Nothing is filled in. */
export function takeSnapshot({ tracker, recognizer, motion }: InspectorSource): Snapshot {
  const { packet, phase, stage, telemetry } = tracker;
  const model = recognizer?.model ?? { status: "unused" as const };
  const result = recognizer?.result ?? UNAVAILABLE;
  const live = packet?.source === "mediapipe-live";
  const letters = stage === "letters";
  const ready = model.status === "ready";
  const normalized = packet?.normalized;
  const subset = (ready && model.card.subset) || config.stageB.activeSubset;
  const seen = normalized ? handsSeen(normalized) : "None";
  const taught = result.source === "few-shot-local";
  const { camera } = telemetry;

  return {
    source: packet ? (live ? "camera" : "simulated") : "none",
    phase,
    stage,
    telemetry,
    aspect: camera && aspectLabel(camera.width, camera.height),
    hands: seen,
    handPoints: (["Left", "Right"] as const).flatMap((hand) => {
      const found = packet?.frame.hands.find(({ handedness }) => handedness === hand);
      return found ? [{ hand, found: found.landmarks.filter(finite).length, of: HAND_LANDMARK_COUNT }] : [];
    }),
    body: normalized?.holistic
      ? {
          name: subset,
          filled: filledPoints(normalized.holistic, normalized.slotPresent),
          of: normalized.holistic.length / 3,
        }
      : null,
    signals: live ? readSignals(packet, letters ? motion.wrist : motion.energy) : readSignals(null, 0),
    motionLimit: letters
      ? { value: DEFAULT_COMMIT_TIMING.moveSpeed, meaning: "counts as moving" }
      : { value: DEFAULT_SEGMENTER.startEnergy, meaning: "starts a sign" },
    model: taught
      ? { kind: "taught", label: "Your taught signs" }
      : model.status === "ready"
        ? { kind: letters ? "letters" : "signs", label: `${letters ? "Stage A, letters" : "Stage B, signs"}: ${model.card.modelVersion}` }
        : model.status === "missing"
          ? { kind: "none", label: "No ONNX model loaded" }
          : model.status === "locked"
            ? { kind: "locked", label: "Experimental, switched off" }
          : model.status === "loading"
            ? { kind: "loading", label: "Loading" }
            : model.status === "unused"
              ? { kind: "unused", label: "Not used while recording" }
            : { kind: "error", label: model.message },
    candidates: result.candidates,
    candidateKind: taught ? "similarity" : "confidence",
    inferenceMs: result.latencyMs || null,
    embedding: result.embedding ? { size: result.embedding.length, norm: Math.hypot(...result.embedding) } : null,
    threshold: ready ? (recognizer?.vote?.threshold ?? model.card.threshold) : null,
    votes: recognizer?.vote && live ? { cast: recognizer.commit.votes ?? [], needed: recognizer.vote.needed, window: recognizer.vote.window } : null,
    commit:
      recognizer && ready && letters && live
        ? {
            phase: commitPhase(recognizer.commit.state, seen !== "None"),
            progress: recognizer.commit.progress,
            guard: guardStatus(recognizer.commit.state),
          }
        : null,
    segment: recognizer && !letters && live ? recognizer.segment : null,
  };
}

/** The exact request "Polish online" would send for these words, and how many words it hides. */
export function outboundPreview(words: Word[], language: Language): { request: TranslateRequest; hidden: number } | null {
  if (!words.length) return null;
  const { request } = maskRequest(words, language, "gloss-to-english");
  const hidden = request.glossCandidates.filter(([top]) => top.gloss.startsWith("CUSTOM-")).length;
  return { request, hidden };
}

const round = (value: number) => Math.round(value * 1e4) / 1e4;

/** One frame as the tracker gave it and as the models receive it, for the active hand. */
export function landmarkSample({ source, frame, normalized }: TrackerPacket) {
  const hand = frame.hands.find(({ handedness }) => handedness === normalized.primaryHandedness);
  return {
    source,
    frame: { width: frame.width, height: frame.height, timestampMs: Math.round(frame.timestampMs) },
    normalizerVersion: config.normalizerVersion,
    hand: hand
      ? {
          handedness: hand.handedness,
          score: round(hand.score),
          raw: hand.landmarks.map(({ x, y, z }) => [round(x), round(y), round(z)]),
          normalized: Array.from({ length: HAND_LANDMARK_COUNT }, (_, i) =>
            normalized.primary63.slice(i * 3, i * 3 + 3).map(round)
          ),
        }
      : null,
  };
}
