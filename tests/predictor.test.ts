import { describe, expect, it } from "vitest";
import config from "@/config/landmark-config.json";
import { cardProblem, modelCardSchema, OnnxPredictor, topCandidates, type ModelCard } from "@/lib/onnxPredictor";
import { flattenInput } from "@/lib/predictor";

const CARD: ModelCard = {
  stage: "letters",
  modelVersion: "test-1",
  modelFile: "letters.onnx",
  normalizerVersion: config.normalizerVersion,
  language: "asl",
  dialect: null,
  trainingData: "real",
  labels: ["A", "B", "C", "D"],
  inputShape: [1, 21, 3],
  subset: null,
  useZ: config.useZ,
  temperature: 1,
  threshold: 0.8,
};

class FakeTensor {
  constructor(readonly type: string, readonly data: Float32Array, readonly dims: number[]) {}
}
function predictor() {
  const feeds: Record<string, FakeTensor>[] = [];
  const session = {
    inputNames: ["frames"],
    run: async (feed: Record<string, FakeTensor>) => {
      feeds.push(feed);
      return {
        logits: { data: Float32Array.from([0, 3, 1, 2]) },
        embedding: { data: Float32Array.from([0.6, 0.8]) },
      };
    },
    release: async () => {},
  };
  const instance = new OnnxPredictor({ Tensor: FakeTensor } as never, session as never, CARD);
  return { instance, feeds };
}
const INPUT = { frames: new Float32Array(63), shape: [1, 21, 3] as [number, number, number] };

describe("predict contract", () => {
  it("returns the top 3 with confidences, the embedding and a measured latency", async () => {
    const { instance, feeds } = predictor();
    const result = await instance.predict({ ...INPUT, language: "asl" }, { withEmbedding: true });
    expect(feeds[0].frames.dims).toEqual([1, 1, 21, 3]);
    expect(result.candidates.map(({ gloss }) => gloss)).toEqual(["B", "D", "C"]);
    expect(result.embedding).toHaveLength(2);
    expect(result.source).toBe("onnx-local");
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("returns nothing for a language it was not trained on", async () => {
    const { instance, feeds } = predictor();
    const result = await instance.predict({ ...INPUT, language: "ksl" });
    expect([result.candidates, result.source, feeds.length]).toEqual([[], "unavailable", 0]);
  });

  it("rejects input of the wrong size", async () => {
    const { instance } = predictor();
    await expect(
      instance.predict({ frames: new Float32Array(126), shape: [1, 42, 3], language: "asl" })
    ).rejects.toThrow(/expects input/);
    expect(() => flattenInput({ ...INPUT, frames: [[1, 2]], language: "asl" })).toThrow(/2 values/);
  });

  it("applies the temperature", () => {
    const sharp = topCandidates([0, 3, 1, 2], CARD)[0].confidence;
    expect(topCandidates([0, 3, 1, 2], { ...CARD, temperature: 3 })[0].confidence).toBeLessThan(sharp);
  });
});

describe("model card checks", () => {
  it("accepts a matching real model and refuses the rest", () => {
    expect(cardProblem(CARD, "letters")).toBeNull();
    expect(cardProblem({ ...CARD, trainingData: "synthetic-smoke-test" }, "letters")).toMatch(/real signing/);
    expect(cardProblem({ ...CARD, normalizerVersion: "old" }, "letters")).toMatch(/different landmark/);
    expect(cardProblem(CARD, "words")).toMatch(/not a words model/);
  });

  it("refuses file names that leave the models folder", () => {
    expect(modelCardSchema.safeParse({ ...CARD, modelFile: "../x.onnx" }).success).toBe(false);
  });
});
