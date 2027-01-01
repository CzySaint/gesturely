import { describe, expect, it } from "vitest";
import { confusedPairs, groupTrials, parseExperiments, readResultFile } from "@/lib/experiments";

const run = {
  kind: "search", stage: "letters", model: "mlp", features: "xy", trainingData: "real", fold: 0,
  top1: 0.5, top3: 0.6, macroF1: 0.4,
};
const evaluation = { top1: 0.5, top3: 0.7, macroF1: 0.4, samples: 20, signers: 2, labels: ["A", "B"], confusionMatrix: [[7, 3], [1, 9]] };
const card = { stage: "letters", modelVersion: "letters-1", labels: ["A", "B"], evaluation };

describe("training result files", () => {
  it("averages one model over its groups of signers", () => {
    const rows = parseExperiments([run, { ...run, fold: 1, macroF1: 0.6 }, { ...run, model: "linear" }].map((row) => JSON.stringify(row)).join("\n"));
    const trials = groupTrials(rows);
    expect(trials).toHaveLength(2);
    const mlp = trials.find(({ name }) => name === "mlp")!;
    expect(mlp.macroF1).toBeCloseTo(0.5);
    expect(mlp.folds.map(({ fold }) => fold)).toEqual([0, 1]);
  });

  it("recognizes each kind of file by its contents", () => {
    const text = (value: unknown) => JSON.stringify(value);
    expect(readResultFile(text(run)).kind).toBe("experiments");
    expect(readResultFile(`${text(run)}\n{broken\n${text(run)}`)).toMatchObject({ kind: "experiments", skipped: 1 });
    expect(readResultFile(text({ ...evaluation, trainingData: "real" }))).toMatchObject({ kind: "scores", matrix: { matrix: [[7, 3], [1, 9]] } });
    expect(readResultFile(text({ ...card, trainingData: "real" }))).toMatchObject({ kind: "scores", title: "letters-1" });
    expect(readResultFile(text({ labels: ["A", "B"], matrix: [[1, 0], [0, 1]] })).kind).toBe("matrix");
    expect(readResultFile(text([{ true: "M", predicted: "N", count: 3 }])).kind).toBe("pairs");
  });

  it("never shows scores from made-up data", () => {
    const fake = "synthetic-smoke-test";
    expect(() => readResultFile(JSON.stringify({ ...run, trainingData: fake }))).toThrow(/real data/);
    expect(() => readResultFile(JSON.stringify({ ...evaluation, trainingData: fake }))).toThrow(/made-up data/);
    expect(() => readResultFile(JSON.stringify({ ...card, trainingData: fake }))).toThrow(/made-up data/);
  });

  it("refuses anything else", () => {
    for (const text of ["", "hello", "{}", "[]", JSON.stringify({ labels: ["A", "B"], matrix: [[1]] })]) {
      expect(() => readResultFile(text)).toThrow();
    }
  });

  it("lists mistakes, most common first, without correct answers", () => {
    expect(confusedPairs({ labels: ["A", "B"], matrix: [[7, 3], [5, 9]] })).toEqual([
      { true: "B", predicted: "A", count: 5 },
      { true: "A", predicted: "B", count: 3 },
    ]);
  });
});
