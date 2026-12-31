import type { Language } from "./normalizeLandmarks";

/** A sequence of normalized frames, flattened in [T, K, C] order. */
export interface PredictionInput {
  frames: Float32Array | number[][];
  shape: [frames: number, keypoints: number, channels: number];
  language: Language;
  dialect?: string;
  /** 1 for real frames, 0 for padding. Length T. */
  mask?: Uint8Array;
}

export interface PredictionCandidate {
  gloss: string;
  confidence: number;
}

export type PredictionSource =
  | "onnx-local"
  | "few-shot-local"
  /** Reserved for old recordings. The finger-extension heuristic has been removed. */
  | "heuristic-legacy"
  | "unavailable";

export interface PredictionResult {
  /** Best first, at most 3. Empty when the model is unavailable or the language differs. */
  candidates: PredictionCandidate[];
  /**
   * Unit-length encoder output, shared across language heads. Used for few-shot
   * "Teach a Sign" matching and for KSL transfer.
   */
  embedding?: number[];
  source: PredictionSource;
  /** Measured wall-clock time of this call. 0 when nothing ran. */
  latencyMs: number;
  modelVersion: string;
}

export interface PredictOptions {
  /** Return the embedding as well as the candidates */
  withEmbedding?: boolean;
}

/**
 * The only thing the UI knows about recognition. If asked for a language it was not
 * trained on, a predictor returns no candidates: it must never pass off one language's
 * predictions as another's.
 */
export interface SignPredictor {
  readonly modelVersion: string;
  readonly languages: readonly Language[];
  predict(input: PredictionInput, options?: PredictOptions): Promise<PredictionResult>;
  dispose(): Promise<void>;
}

export const UNAVAILABLE: PredictionResult = {
  candidates: [],
  source: "unavailable",
  latencyMs: 0,
  modelVersion: "none",
};

/** Checks that a prediction input is self-consistent, and returns its frames flattened. */
export function flattenInput({ frames, shape, mask }: PredictionInput): Float32Array {
  const [t, k, c] = shape;
  const flat = frames instanceof Float32Array ? frames : Float32Array.from(frames.flat());
  if (flat.length !== t * k * c) {
    throw new Error(`Prediction input has ${flat.length} values, shape needs ${t * k * c}`);
  }
  if (mask && mask.length !== t) {
    throw new Error(`Prediction mask has ${mask.length} entries, shape needs ${t}`);
  }
  return flat;
}
