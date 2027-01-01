import { z } from "zod";
import config from "../config/landmark-config.json";
import {
  resampleIndices,
  type HandObservation,
  type Language,
  type NormalizedFrame,
  type TrackedFrame,
} from "./normalizeLandmarks";
import type { PredictionResult } from "./predictor";

/** Recordings needed before a taught sign can be recognized */
export const MIN_EXAMPLES = 3;
export const PACK_FORMAT = "gesturely-sign-pack-1";
/** Geometric descriptor version. Vectors from different descriptors are never compared. */
export const GEOMETRIC_DESCRIPTOR = `geometric-1/${config.normalizerVersion}`;
/** v4 of the normalizer changed only broken points, which these vectors cannot contain. */
const SAME_GEOMETRY = "geometric-1/wrist-palm-aspect-v3";

/** Whether vectors made with `descriptor` can be compared with new ones made with `wanted`. */
export const comparable = (descriptor: string, wanted: string): boolean =>
  descriptor === wanted || (descriptor === SAME_GEOMETRY && wanted === GEOMETRIC_DESCRIPTOR);

export const taughtSignSchema = z.object({
  id: z.string().min(1).max(100),
  gloss: z.string().trim().min(1).max(40),
  language: z.enum(["asl", "ksl"]),
  dialect: z.string().max(60).nullable(),
  /** Which descriptor or encoder made the vectors. Values are near 1, and a huge one would break matching. */
  descriptor: z.string().max(120),
  examples: z.array(z.array(z.number().min(-1000).max(1000)).min(8).max(1024)).min(1).max(50),
  createdAt: z.string().max(40),
});
export type TaughtSign = z.infer<typeof taughtSignSchema>;

export const signPackSchema = z.object({
  format: z.literal(PACK_FORMAT),
  signs: z.array(taughtSignSchema).max(500),
});

export interface MatchSettings {
  /** Below this cosine similarity the answer is "Unknown" */
  minSimilarity: number;
  /** The best sign must beat the runner-up by this much */
  minMargin: number;
}

/** Uncalibrated starting points: users can adjust both. */
export const DEFAULT_MATCH: MatchSettings = { minSimilarity: 0.85, minMargin: 0.03 };

export interface Match {
  gloss: string | null;
  /** Best similarity per sign, highest first. Similarities, not probabilities. */
  scores: { id: string; gloss: string; similarity: number }[];
}

const DESCRIPTOR_FRAMES = 8;
const TIPS = [4, 8, 12, 16, 20];
/** Each finger as the joint chain it bends along */
const CHAINS = [
  [0, 1, 2, 3, 4],
  [0, 5, 6, 7, 8],
  [0, 9, 10, 11, 12],
  [0, 13, 14, 15, 16],
  [0, 17, 18, 19, 20],
];

/**
 * Describes a recording without any trained model: finger bends, fingertip spread, palm
 * direction and hand path over 8 moments. An experimental stand-in until an encoder's
 * embedding is available.
 */
export function describeGeometry(frames: { frame: TrackedFrame; normalized: NormalizedFrame }[]): number[] {
  const usable = frames.filter(({ normalized }) => normalized.handCount > 0);
  if (usable.length === 0) throw new Error("No hands were visible in this recording");
  const picked = resampleIndices(usable.length, DESCRIPTOR_FRAMES).map((i) => usable[i]);
  const features: number[] = [];
  for (const [slot, handedness] of (["Left", "Right"] as const).entries()) {
    const wrists = picked.map(({ frame }) => wristOf(frame, handedness));
    const seen = wrists.filter((wrist) => wrist !== null);
    const mean = seen.length
      ? [0, 1].map((axis) => seen.reduce((sum, wrist) => sum + wrist[axis], 0) / seen.length)
      : [0, 0];
    picked.forEach(({ normalized }, i) => {
      const present = normalized.slotPresent[slot];
      const hand = normalized.vector126.slice(slot * 63, slot * 63 + 63);
      features.push(present ? 1 : -1, ...(present ? handShape(hand) : new Array(23).fill(0)));
      const wrist = wrists[i];
      features.push(...[0, 1].map((axis) => (wrist ? clamp(wrist[axis] - mean[axis], 2) : 0)));
    });
  }
  return unit(features);
}

/** Wrist position in palm lengths, so the path does not depend on distance to the camera. */
function wristOf(frame: TrackedFrame, handedness: HandObservation["handedness"]) {
  const hand = frame.hands.find((h) => h.handedness === handedness);
  if (!hand) return null;
  const aspect = frame.width / frame.height;
  const [wrist, palm] = [hand.landmarks[0], hand.landmarks[9]];
  const size = Math.max(Math.hypot((palm.x - wrist.x) * aspect, palm.y - wrist.y), 1e-6);
  return [(wrist.x * aspect) / size, wrist.y / size];
}

/** 23 numbers, each roughly centered on zero so that cosine similarity can separate shapes. */
function handShape(hand63: number[]): number[] {
  const at = (i: number) => hand63.slice(i * 3, i * 3 + 3);
  const minus = (a: number[], b: number[]) => a.map((value, i) => value - b[i]);
  const cosine = (a: number[], b: number[]) => {
    const size = Math.hypot(...a) * Math.hypot(...b);
    return size > 1e-9 ? a.reduce((sum, value, i) => sum + value * b[i], 0) / size : 0;
  };
  const bends = CHAINS.flatMap((chain) =>
    [1, 2].map((i) =>
      cosine(minus(at(chain[i]), at(chain[i - 1])), minus(at(chain[i + 2]), at(chain[i + 1])))
    )
  );
  const reach = TIPS.map((tip) => Math.hypot(...at(tip)) - 1.4);
  const spread = TIPS.slice(1).map((tip, i) => Math.hypot(...minus(at(tip), at(TIPS[i]))) - 0.5);
  const thumbTouch = [8, 12].map((tip) => Math.hypot(...minus(at(tip), at(4))) - 0.8);
  const palm = at(9);
  return [...bends, ...reach, ...spread, ...thumbTouch, palm[0], palm[1]];
}

const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));

export function unit(vector: number[]): number[] {
  const size = Math.hypot(...vector);
  return size > 0 ? vector.map((value) => value / size) : vector;
}

const dot = (a: number[], b: number[]) => a.reduce((sum, value, i) => sum + value * b[i], 0);

function centroid(examples: number[][]): number[] {
  return unit(examples[0].map((_, i) => examples.reduce((sum, e) => sum + e[i], 0)));
}

/** Compares a recording with every taught sign that has enough compatible examples. */
export function matchSign(
  vector: number[],
  descriptor: string,
  signs: TaughtSign[],
  language: Language,
  settings: MatchSettings = DEFAULT_MATCH
): Match {
  const query = unit(vector);
  const scores = signs
    .filter(
      (sign) =>
        comparable(sign.descriptor, descriptor) &&
        sign.language === language &&
        sign.examples.length >= MIN_EXAMPLES &&
        sign.examples.every((example) => example.length === query.length)
    )
    .map((sign) => ({
      id: sign.id,
      gloss: sign.gloss,
      similarity: dot(query, centroid(sign.examples)),
    }))
    .sort((a, b) => b.similarity - a.similarity);
  const [best, second] = scores;
  const accepted =
    best &&
    best.similarity >= settings.minSimilarity &&
    (!second || best.similarity - second.similarity >= settings.minMargin);
  return { gloss: accepted ? best.gloss : null, scores };
}

/** Presents a match through the shared prediction contract. */
export function matchToPrediction(match: Match, embedding: number[], latencyMs: number): PredictionResult {
  return {
    candidates: match.gloss
      ? match.scores.slice(0, 3).map(({ gloss, similarity }) => ({ gloss, confidence: Math.max(0, similarity) }))
      : [],
    embedding,
    source: "few-shot-local",
    latencyMs,
    modelVersion: GEOMETRIC_DESCRIPTOR,
  };
}

export function exportPack(signs: TaughtSign[]): string {
  return JSON.stringify({ format: PACK_FORMAT, signs });
}

/** Parses a shared pack. Throws a readable error if it is not one. */
export function importPack(text: string): TaughtSign[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("This file is not valid JSON.");
  }
  const parsed = signPackSchema.safeParse(data);
  if (!parsed.success) throw new Error("This file is not a Gesturely sign pack.");
  for (const sign of parsed.data.signs) {
    if (sign.examples.some((example) => example.length !== sign.examples[0].length)) {
      throw new Error(`"${sign.gloss}" has examples of different sizes.`);
    }
  }
  return parsed.data.signs;
}

const SETTINGS_KEY = "gesturely-match-settings";

export function loadMatchSettings(): MatchSettings {
  try {
    const range = z.number().min(0).max(1);
    const saved = z.object({ minSimilarity: range, minMargin: range });
    return saved.parse(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "null"));
  } catch {
    return DEFAULT_MATCH;
  }
}

export function saveMatchSettings(settings: MatchSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Storage is blocked. The settings still apply until the page closes.
  }
}
