"use client";

import { useState } from "react";
import { runDeviceBenchmark, type DeviceBenchmark } from "@/lib/benchmark";
import { formatMs } from "@/lib/format";
import type { StageName } from "@/lib/tracking";
import { CopyButton } from "./ui/CopyButton";
import { DataRows, Section, type Row } from "./ui/Layout";
import { Notice } from "./ui/Notice";
import { SkeletonGroup, SkeletonRows } from "./ui/Skeleton";

/** Measures this device. Shows nothing until a test has really run. */
export function DeviceCheck({ stage, title, disabled = false }: { stage: StageName; title: string; disabled?: boolean }) {
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DeviceBenchmark | null>(null);

  const run = async () => {
    setError(null);
    setResult(null);
    setStep("Starting…");
    try {
      setResult(await runDeviceBenchmark(stage, setStep));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The test could not run.");
    } finally {
      setStep(null);
    }
  };

  const start = (from: DeviceBenchmark["starts"][number]) => `${(from.ms / 1000).toFixed(1)} s, from ${from.from}`;
  const rows: Row[] = result
    ? [
        ["First start", start(result.starts[0])],
        ["Second start", start(result.starts[1])],
        ["Highest tracking speed", `${result.tracker.maxFps.toFixed(0)} FPS`],
        ["Time per frame", formatMs(result.tracker.medianMs)],
        ["Slowest 5% of frames", formatMs(result.tracker.p95Ms)],
        ["Tracker runs on", result.tracker.delegate],
        ["Recognition model", result.recognizer ? formatMs(result.recognizer.medianMs) : "Not trained yet"],
      ]
    : [];

  return (
    <Section title={title}>
      <p className="text-sm text-soft">
        Starts the tracker twice, then times 50 camera frames. Show your hand for a realistic result. Nothing is uploaded.
      </p>
      <div className="my-3 flex flex-wrap items-center gap-3">
        <button type="button" className="key" onClick={run} disabled={step !== null || disabled}>
          {step ? "Measuring…" : result ? "Measure again" : "Measure this device"}
        </button>
        {disabled && <span className="text-sm text-soft">Stop the camera first.</span>}
        {step && <span role="status" className="text-sm font-semibold">{step}</span>}
      </div>
      {error && <Notice kind="error" title="The test did not finish"><p>{error}</p></Notice>}
      {step && <SkeletonGroup label="results"><SkeletonRows rows={7} /></SkeletonGroup>}
      {result && (
        <div className="space-y-3">
          {result.input === "blank frames" && (
            <Notice kind="caution" title="Measured without a camera"><p>Blank frames were used, so real signing will be slower or faster than this.</p></Notice>
          )}
          <DataRows rows={rows} />
          <CopyButton text={() => JSON.stringify(result, null, 2)} />
          <details className="text-sm">
            <summary className="font-semibold">Keep this result</summary>
            <p className="my-2 text-soft">Save the JSON as result.json, then run <code className="font-mono text-xs">node scripts/benchmark_report.mjs add result.json</code></p>
            <pre tabIndex={0} aria-label="Benchmark JSON" className="max-h-48 overflow-auto border border-hair bg-field p-3 font-mono text-xs">{JSON.stringify(result, null, 2)}</pre>
          </details>
        </div>
      )}
    </Section>
  );
}
