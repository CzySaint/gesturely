#!/usr/bin/env node
// Device benchmarks: checks a result copied from the app, stores it, and prints a report.
//   node scripts/benchmark_report.mjs add result.json   (or "-" to paste it)
//   node scripts/benchmark_report.mjs                   prints everything measured so far
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { z } from "zod";

const METRICS = process.env.METRICS_FILE ?? new URL("../config/metrics.json", import.meta.url);
const ms = z.number().positive().max(600_000);

export const benchmarkSchema = z.strictObject({
  format: z.literal("gesturely-benchmark-1"),
  measuredAt: z.iso.datetime(),
  device: z.strictObject({
    browser: z.string().max(60),
    platform: z.string().max(60),
    mobile: z.boolean(),
    cores: z.number().int().positive().nullable(),
  }),
  stage: z.enum(["letters", "words"]),
  input: z.enum(["camera", "blank frames"]),
  starts: z.array(z.strictObject({ from: z.enum(["download", "browser cache"]), ms })).length(2),
  tracker: z.strictObject({
    delegate: z.enum(["GPU", "CPU"]),
    frames: z.number().int().min(50),
    medianMs: ms,
    p95Ms: ms,
    maxFps: z.number().positive().max(1000),
  }),
  recognizer: z.strictObject({ modelVersion: z.string().max(120), medianMs: z.number().nonnegative() }).nullable(),
});

const percent = (value) => (value == null ? "—" : `${(value * 100).toFixed(1)}%`);
const table = (head, rows) =>
  [head, head.map(() => "---"), ...rows].map((cells) => `| ${cells.join(" | ")} |`).join("\n");

export function report(metrics) {
  const models = ["letters", "words"].map((stage) => {
    const result = metrics[stage];
    return result
      ? [stage, percent(result.top1), percent(result.top3), percent(result.macroF1), percent(result.baseline?.macroF1), result.signers, percent(result.acceptedShare), percent(result.acceptedPrecision)]
      : [stage, "Not trained yet", ...Array(6).fill("—")];
  });
  const devices = (metrics.deviceBenchmarks ?? []).map(({ device, stage, input, starts, tracker, recognizer }) => [
    `${device.browser}, ${device.platform}${device.mobile ? " (phone)" : ""}`,
    stage,
    input,
    starts.map(({ from, ms: time }) => `${(time / 1000).toFixed(1)} s ${from}`).join(", "),
    `${tracker.maxFps.toFixed(0)} FPS on ${tracker.delegate}`,
    `${tracker.medianMs} / ${tracker.p95Ms} ms`,
    recognizer ? `${recognizer.medianMs} ms` : "Not trained yet",
  ]);
  return [
    "# Gesturely measurements",
    "## Recognition on signers the model has never seen",
    table(["Model", "Top-1", "Top-3", "Macro-F1", "Baseline F1", "Signers", "Answered", "Right when answered"], models),
    "## Devices",
    devices.length
      ? table(["Device", "Mode", "Input", "Starts", "Tracking", "Median / p95", "Recognition"], devices)
      : "No device has been measured yet. Run the benchmark on /workspace or /demo-hub.",
    "Continuous signing (coverage F1) and human ratings are scored by hand: see docs/VALIDATION_PROTOCOL.md.",
  ].join("\n\n");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [command, file] = process.argv.slice(2);
  const metrics = JSON.parse(readFileSync(METRICS, "utf8"));
  if (command === "add") {
    if (!file) throw new Error('Name a file, or "-" to paste the result');
    const parsed = benchmarkSchema.safeParse(JSON.parse(readFileSync(file === "-" ? 0 : file, "utf8")));
    if (!parsed.success) {
      console.error(`Not saved. This is not a benchmark result:\n${z.prettifyError(parsed.error)}`);
      process.exit(1);
    }
    const saved = metrics.deviceBenchmarks ?? [];
    if (saved.some(({ measuredAt }) => measuredAt === parsed.data.measuredAt)) {
      console.error("Not saved. This result is already in config/metrics.json.");
      process.exit(1);
    }
    metrics.deviceBenchmarks = [...saved, parsed.data];
    writeFileSync(METRICS, `${JSON.stringify(metrics, null, 2)}\n`);
  } else if (command) {
    console.error("Usage: node scripts/benchmark_report.mjs [add <file or ->]");
    process.exit(1);
  }
  console.log(report(metrics));
}
