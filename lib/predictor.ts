import { classifyNormalizedVectorLocally } from "./demoSigns";
import {
  DIALECT,
  LANGUAGE,
  PACK_ID,
  type Language,
  type NormalizedFramePayload,
} from "./normalizeLandmarks";

export interface PredictionCandidate {
  gloss: string;
  confidence: number;
}

export interface PredictionResult {
  /** Best first, at most 3 */
  candidates: PredictionCandidate[];
  source: "local" | "api";
  modelId: string;
  /** Which language head produced the candidates */
  language: Language;
  dialect: string | null;
  packId: string;
  /**
   * Unit-length pose-encoder output, independent of the language head. Reserved for
   * few-shot "Teach a Sign" matching by cosine similarity. Omitted if unavailable.
   */
  embedding?: number[];
}

export interface PredictOptions {
  /** Defaults to the language and dialect in config/landmark-config.json */
  language?: Language;
  dialect?: string | null;
}

/**
 * The only thing the UI knows about recognition. Implementations take T normalized
 * frames, oldest first, and can be swapped (heuristic, ONNX Runtime Web, remote API)
 * without touching React. ASL and KSL heads can share one pose encoder behind this.
 * If asked for a language outside `languages`, return no candidates: never pass off
 * one language's predictions as another's.
 */
export interface SignPredictor {
  readonly modelId: string;
  readonly languages: readonly Language[];
  predict(sequence: NormalizedFramePayload[], options?: PredictOptions): Promise<PredictionResult>;
}

/**
 * Finger-extension heuristic that stands in until a trained model exists. It is not
 * a recognizer: it scores 5/26 on this repo's own synthetic letters. It reads only
 * the last frame, so the render loop can call predictSync() directly.
 */
export class HeuristicPredictor implements SignPredictor {
  readonly modelId = "heuristic-finger-extension-v0";
  readonly languages = ["asl"] as const satisfies readonly Language[];

  predictSync(sequence: NormalizedFramePayload[], options: PredictOptions = {}): PredictionResult {
    const language = options.language ?? LANGUAGE;
    const supported = this.languages.some((known) => known === language);
    const frame = sequence.at(-1);
    const candidates =
      supported && frame && frame.handCount > 0
        ? classifyNormalizedVectorLocally(frame.primary63).map(({ label, confidence }) => ({
            gloss: label,
            confidence,
          }))
        : [];
    return {
      candidates,
      source: "local",
      modelId: this.modelId,
      language,
      dialect: options.dialect ?? (language === LANGUAGE ? DIALECT : null),
      packId: PACK_ID,
    };
  }

  async predict(
    sequence: NormalizedFramePayload[],
    options?: PredictOptions
  ): Promise<PredictionResult> {
    return this.predictSync(sequence, options);
  }
}
