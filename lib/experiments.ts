import { z } from "zod";

/** One line of ml/experiments.jsonl, as ml/search.py writes it. */
const experimentSchema = z.object({
  kind: z.string(),
  stage: z.enum(["letters", "words"]),
  model: z.string(),
  features: z.string(),
  trainingData: z.literal("real"),
  top1: z.number(),
  top3: z.number(),
  macroF1: z.number(),
  onnxBytes: z.number().optional(),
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
