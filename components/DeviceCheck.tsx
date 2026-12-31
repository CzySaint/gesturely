"use client";

import { useState } from "react";
import { Copy, Gauge } from "lucide-react";
import { runDeviceBenchmark, type DeviceBenchmark } from "@/lib/benchmark";
import type { StageName } from "@/lib/tracking";
import { CARD, PRIMARY, SECONDARY } from "./ui";

/** Measures this device. Shows nothing until a test has really run. */
export function DeviceCheck({ stage, title, disabled = false }: { stage: StageName; title: string; disabled?: boolean }) {
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DeviceBenchmark | null>(null);
  const [copied, setCopied] = useState(false);

  const run = async () => {
    setError(null);
    setResult(null);
    setCopied(false);
    setStep("Starting...");
    try {
      setResult(await runDeviceBenchmark(stage, setStep));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The test could not run.");
    } finally {
      setStep(null);
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(result, null, 2));
      setCopied(true);
    } catch {
      setError("Copying is blocked. Select the text below instead.");
    }
  };

  const start = (from: DeviceBenchmark["starts"][number]) => `${(from.ms / 1000).toFixed(1)} s (${from.from})`;
  const rows: [string, string][] = result
    ? [
        ["First start", start(result.starts[0])],
        ["Second start", start(result.starts[1])],
        ["Highest tracking speed", `${result.tracker.maxFps.toFixed(0)} FPS`],
        ["Time per frame", `${result.tracker.medianMs.toFixed(0)} ms, slowest 5%: ${result.tracker.p95Ms.toFixed(0)} ms`],
        ["Tracker runs on", result.tracker.delegate],
        ["Recognition model", result.recognizer ? `${result.recognizer.medianMs.toFixed(1)} ms` : "Not trained yet"],
      ]
    : [];

  return (
    <section className={CARD}>
      <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
        <Gauge className="h-4 w-4 text-cyan-400" /> {title}
      </h2>
      <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
        Times the tracker on 50 camera frames, right here. Show your hand for a realistic result.
        Nothing is uploaded.
      </p>
      <button type="button" className={`mt-3 ${PRIMARY}`} onClick={run} disabled={step !== null || disabled}>
        Run 50-frame device benchmark
      </button>
      {disabled && <p className="mt-2 text-xs text-zinc-500">Stop the camera first.</p>}
      {step && <p role="status" className="mt-2 text-xs text-cyan-300">{step}</p>}
      {error && <p role="alert" className="mt-2 text-xs text-amber-200">{error}</p>}
      {result && (
        <div className="mt-3 space-y-3">
          <dl className="grid gap-x-4 gap-y-2 text-xs sm:grid-cols-2">
            {rows.map(([name, value]) => (
              <div key={name}>
                <dt className="text-zinc-500">{name}</dt>
                <dd className="font-mono text-zinc-100">{value}</dd>
              </div>
            ))}
          </dl>
          {result.input === "blank frames" && (
            <p className="text-xs text-amber-200">No camera was available, so blank frames were used. Real signing will differ.</p>
          )}
          <button type="button" className={SECONDARY} onClick={copy}>
            <Copy className="h-4 w-4" /> {copied ? "Copied" : "Copy JSON"}
          </button>
          <details className="text-xs text-zinc-400">
            <summary className="cursor-pointer">Show JSON</summary>
            <pre className="mt-2 max-h-48 overflow-auto rounded-lg border border-zinc-800 bg-zinc-950 p-2 font-mono text-[11px] text-zinc-300">
              {JSON.stringify(result, null, 2)}
            </pre>
            <p className="mt-2">Save it with <code className="font-mono">node scripts/benchmark_report.mjs add result.json</code></p>
          </details>
        </div>
      )}
    </section>
  );
}
