import type { InferenceSession, Tensor } from "onnxruntime-web";
import { z } from "zod";
import config from "../config/landmark-config.json";
import metrics from "../config/metrics.json";
import { fetchAsset, recognizerUrls, type ProgressCallback } from "./assets";
import type { Language } from "./normalizeLandmarks";
import {
  flattenInput,
  UNAVAILABLE,
  type PredictionInput,
  type PredictionResult,
  type PredictOptions,
  type SignPredictor,
} from "./predictor";
import type { StageName } from "./tracking";

/** Written by ml/export_onnx.py next to each model. */
export const modelCardSchema = z.object({
  stage: z.enum(["letters", "words"]),
  modelVersion: z.string(),
  modelFile: z.string().regex(/^[\w.-]+\.onnx$/),
  normalizerVersion: z.string(),
  language: z.enum(["asl", "ksl"]),
  dialect: z.string().nullable(),
  /** "synthetic-smoke-test" models exist only to test the pipeline and are refused here. */
  trainingData: z.enum(["real", "synthetic-smoke-test"]),
  labels: z.array(z.string()).min(2),
  inputShape: z.tuple([z.number(), z.number(), z.number()]),
  /** Stage B only: which keypoint subset the model was trained on */
  subset: z.string().nullable(),
  useZ: z.boolean(),
  /** Softmax temperature and commit threshold, both fitted on validation signers */
  temperature: z.number().positive(),
  threshold: z.number().min(0).max(1),
});
export type ModelCard = z.infer<typeof modelCardSchema>;

export type ModelLoad =
  | { status: "ready"; predictor: OnnxPredictor; card: ModelCard }
  | { status: "missing" }
  /** Trained, but not reliable enough to run unless someone switches it on */
  | { status: "locked" }
  | { status: "error"; message: string };

type Ort = typeof import("onnxruntime-web");

/**
 * True for a model whose training run found no confidence at which it is as precise as the export
 * asks for. It may only run when someone switches it on, and must be labelled as experimental.
 */
export const isExperimental = (stage: StageName): boolean =>
  (metrics[stage] as { thresholdReachedTarget?: boolean } | null)?.thresholdReachedTarget === false;

/**
 * Loads a trained model, or reports honestly that there is none.
 * WebGPU is experimental and off by default: these models are small enough that WASM
 * is the safe choice. It falls back to WASM if WebGPU cannot start.
 */
export async function loadOnnxPredictor(
  stage: StageName,
  options: { onProgress?: ProgressCallback; webgpu?: boolean; experimental?: boolean } = {}
): Promise<ModelLoad> {
  // ml/export_onnx.py installs a model and its test results together.
  if (!metrics[stage]) return { status: "missing" };
  if (isExperimental(stage) && !options.experimental) return { status: "locked" };
  let card: ModelCard | null = null;
  try {
    for (const url of recognizerUrls(`${stage}.card.json`)) {
      const response = await fetch(url).catch(() => null);
      if (response?.ok) {
        card = modelCardSchema.parse(await response.json());
        break;
      }
    }
    if (!card) throw new Error("The trained model could not be downloaded.");
    const problem = cardProblem(card, stage);
    if (problem) return { status: "error", message: problem };

    const bytes = await fetchAsset(recognizerUrls(card.modelFile), options.onProgress);
    const { ort, session } = await createSession(bytes, Boolean(options.webgpu));
    return { status: "ready", predictor: new OnnxPredictor(ort, session, card), card };
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : String(error) };
  }
}

/** Why a model must not be used with this build, or null if it is fine. */
export function cardProblem(card: ModelCard, stage: StageName): string | null {
  if (card.trainingData !== "real") return "This model was not trained on real signing.";
  if (card.stage !== stage) return `This is a ${card.stage} model, not a ${stage} model.`;
  if (card.normalizerVersion !== config.normalizerVersion) {
    return "This model was trained with different landmark settings. Export it again.";
  }
  if (stage === "words" && !(card.subset && card.subset in config.stageB.subsets)) {
    return `This model needs the unknown keypoint set ${card.subset}.`;
  }
  return null;
}

async function createSession(bytes: Uint8Array, webgpu: boolean) {
  const create = async (ort: Ort, provider: "webgpu" | "wasm") => {
    if (provider === "wasm") ort.env.wasm.wasmPaths = "/vendor/ort/";
    // Threads need cross-origin isolation headers, which would block the CDN fallbacks.
    ort.env.wasm.numThreads = 1;
    const session = await ort.InferenceSession.create(bytes, { executionProviders: [provider] });
    return { ort, session };
  };
  if (webgpu && "gpu" in navigator) {
    try {
      return await create((await import("onnxruntime-web/webgpu")) as unknown as Ort, "webgpu");
    } catch {
      // Fall through to WASM.
    }
  }
  return create((await import("onnxruntime-web/wasm")) as unknown as Ort, "wasm");
}

/** Top-3 classes after temperature-scaled softmax. */
export function topCandidates(logits: ArrayLike<number>, card: Pick<ModelCard, "labels" | "temperature">) {
  const scaled = Array.from(logits, (value) => value / card.temperature);
  const max = Math.max(...scaled);
  const weights = scaled.map((value) => Math.exp(value - max));
  const total = weights.reduce((sum, value) => sum + value, 0);
  return weights
    .map((value, i) => ({ gloss: card.labels[i], confidence: value / total }))
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, 3);
}

export class OnnxPredictor implements SignPredictor {
  readonly modelVersion: string;
  readonly languages: readonly Language[];

  constructor(
    private readonly ort: Pick<Ort, "Tensor">,
    private readonly session: InferenceSession,
    private readonly card: ModelCard
  ) {
    this.modelVersion = card.modelVersion;
    this.languages = [card.language];
  }

  async predict(input: PredictionInput, options: PredictOptions = {}): Promise<PredictionResult> {
    if (!this.languages.includes(input.language)) return UNAVAILABLE;
    const shape = this.card.inputShape;
    if (input.shape.some((size, i) => size !== shape[i])) {
      throw new Error(`Model expects input ${shape.join("x")}, got ${input.shape.join("x")}`);
    }
    const startedAt = performance.now();
    const feeds: Record<string, Tensor> = {
      frames: new this.ort.Tensor("float32", flattenInput(input), [1, ...shape]),
    };
    if (this.session.inputNames.includes("mask")) {
      const mask = Float32Array.from(input.mask ?? new Uint8Array(shape[0]).fill(1));
      feeds.mask = new this.ort.Tensor("float32", mask, [1, shape[0]]);
    }
    const output = await this.session.run(feeds);
    return {
      candidates: topCandidates(output.logits.data as Float32Array, this.card),
      embedding: options.withEmbedding
        ? Array.from(output.embedding.data as Float32Array)
        : undefined,
      source: "onnx-local",
      latencyMs: performance.now() - startedAt,
      modelVersion: this.modelVersion,
    };
  }

  async dispose(): Promise<void> {
    await this.session.release();
  }
}
