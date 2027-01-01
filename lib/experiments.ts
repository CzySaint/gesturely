import { z } from "zod";

const stageSchema = z.enum(["letters", "words"]);

/** One line of ml/experiments.jsonl, as ml/search.py writes it: one model on one group of signers. */
const experimentSchema = z.object({
  kind: z.string(),
  stage: stageSchema,
  model: z.string(),
  features: z.string(),
  trainingData: z.literal("real"),
  fold: z.number().optional(),
  motion: z.number().optional(),
  augmentation: z.union([z.string(), z.number()]).optional(),
  pretrain_epochs: z.number().optional(),
  top1: z.number(),
  top3: z.number(),
  macroF1: z.number(),
  parameters: z.number().optional(),
  int8Bytes: z.number().optional(),
  cpuMs: z.number().optional(),
});
export type Experiment = z.infer<typeof experimentSchema>;

/** Real training runs, best first. Smoke tests and damaged lines are left out. */
export function parseExperiments(text: string): Experiment[] {
  return text
    .split("\n")
    .flatMap((line) => {
      try {
        const parsed = experimentSchema.safeParse(JSON.parse(line));
        return parsed.success ? [parsed.data] : [];
      } catch {
        return [];
      }
    })
    .sort((a, b) => b.macroF1 - a.macroF1);
}

export const METRICS = { top1: "Top-1", top3: "Top-3", macroF1: "Macro-F1" } as const;
export type Metric = keyof typeof METRICS;

/** The same model and settings, tried on several groups of signers. */
export interface Trial extends Record<Metric, number> {
  key: string;
  stage: Experiment["stage"];
  /** Model name with the settings that differ between trials */
  name: string;
  features: string;
  folds: Experiment[];
}

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

export function groupTrials(rows: Experiment[]): Trial[] {
  const groups = new Map<string, Experiment[]>();
  for (const row of rows) {
    const { stage, model, features, motion, augmentation, pretrain_epochs } = row;
    const key = [stage, model, features, motion, augmentation, pretrain_epochs].join("|");
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups].map(([key, folds]) => {
    const [first] = folds;
    const settings = [
      first.motion ? `motion ${first.motion}` : null,
      first.augmentation !== undefined ? `augmentation ${first.augmentation}` : null,
      first.pretrain_epochs ? "pretrained" : null,
    ].filter(Boolean);
    return {
      key,
      stage: first.stage,
      name: [first.model, ...settings].join(", "),
      features: first.features,
      folds: [...folds].sort((a, b) => (a.fold ?? 0) - (b.fold ?? 0)),
      top1: mean(folds.map((fold) => fold.top1)),
      top3: mean(folds.map((fold) => fold.top3)),
      macroF1: mean(folds.map((fold) => fold.macroF1)),
    };
  });
}

/** Final scores on signers kept out of training, from evaluation.json or a model card. */
const scoresSchema = z.object({
  top1: z.number(),
  top3: z.number(),
  macroF1: z.number(),
  samples: z.number(),
  signers: z.number(),
  worstClass: z.string().optional(),
  worstClassF1: z.number().optional(),
  baseline: z.object({ macroF1: z.number() }).loose().optional(),
});
export type Scores = z.infer<typeof scoresSchema>;

const cardSchema = z.object({
  stage: stageSchema,
  modelVersion: z.string(),
  trainingData: z.string(),
  labels: z.array(z.string()),
  evaluation: scoresSchema,
});
const evaluationSchema = scoresSchema.extend({ trainingData: z.string(), labels: z.array(z.string()) });
const matrixSchema = z
  .object({ labels: z.array(z.string()).min(2).max(300), matrix: z.array(z.array(z.number().int().min(0))) })
  .refine(({ labels, matrix }) => matrix.length === labels.length && matrix.every((row) => row.length === labels.length));
const pairsSchema = z.array(z.object({ true: z.string(), predicted: z.string(), count: z.number() })).min(1);

export interface Matrix {
  labels: string[];
  matrix: number[][];
}
export interface Pair {
  true: string;
  predicted: string;
  count: number;
}
export type ResultFile =
  | { kind: "experiments"; rows: Experiment[]; skipped: number }
  | { kind: "scores"; title: string; scores: Scores; matrix: Matrix | null }
  | { kind: "matrix"; matrix: Matrix }
  | { kind: "pairs"; pairs: Pair[] };

const REAL = "real";
const NOT_REAL = "This file is from a test run on made-up data, so its numbers are not shown.";

/** Recognizes a file the training run wrote by its contents. Throws a readable error for anything else. */
export function readResultFile(text: string): ResultFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    data = null; // Several lines of JSON, or not JSON at all
  }
  if (data === null || (typeof data === "object" && "kind" in data)) {
    const rows = parseExperiments(text);
    const lines = text.split("\n").filter((line) => line.trim()).length;
    if (!rows.length) throw new Error("No finished training runs on real data were found in this file.");
    return { kind: "experiments", rows, skipped: lines - rows.length };
  }
  const card = cardSchema.safeParse(data);
  if (card.success) {
    if (card.data.trainingData !== REAL) throw new Error(NOT_REAL);
    return { kind: "scores", title: card.data.modelVersion, scores: card.data.evaluation, matrix: null };
  }
  const evaluation = evaluationSchema.safeParse(data);
  if (evaluation.success) {
    if (evaluation.data.trainingData !== REAL) throw new Error(NOT_REAL);
    const { labels } = evaluation.data;
    const full = matrixSchema.safeParse({ labels, matrix: (data as { confusionMatrix?: unknown }).confusionMatrix });
    return { kind: "scores", title: "Final test", scores: evaluation.data, matrix: full.success ? full.data : null };
  }
  const matrix = matrixSchema.safeParse(data);
  if (matrix.success) return { kind: "matrix", matrix: matrix.data };
  const pairs = pairsSchema.safeParse(data);
  if (pairs.success) return { kind: "pairs", pairs: pairs.data };
  throw new Error("This is not a file the training run writes.");
}

/** The mistakes made most often, from a full matrix. */
export function confusedPairs({ labels, matrix }: Matrix, limit = 10): Pair[] {
  return matrix
    .flatMap((row, t) =>
      row.flatMap((count, p) => (count > 0 && t !== p ? [{ true: labels[t], predicted: labels[p], count }] : []))
    )
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}
