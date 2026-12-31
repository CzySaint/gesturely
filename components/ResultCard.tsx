import type { PredictionResult } from "@/lib/predictor";
import { formatMs } from "./Status";
import { CARD } from "./ui";

/** Top-3 candidates, with where they came from. Shows a dash when there is no result. */
export function ResultCard({ result, demoLetter }: { result: PredictionResult; demoLetter: string | null }) {
  const [top, ...others] = result.candidates;
  const fewShot = result.source === "few-shot-local";
  return (
    <section className={CARD}>
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-sm font-semibold text-zinc-100">Recognized</h2>
        <span className="rounded border border-zinc-700 px-1.5 py-0.5 text-right font-mono text-[10px] text-zinc-300">
          {demoLetter
            ? "Hardware simulation"
            : fewShot
              ? "Few-Shot Custom (Unbenchmarked)"
              : result.source === "onnx-local"
                ? `On-device model · ${formatMs(result.latencyMs)}`
                : "No model result"}
        </span>
      </div>
      <p className="mt-1 flex items-baseline gap-3">
        <span className="break-all font-mono text-4xl font-bold text-cyan-400">{demoLetter ?? top?.gloss ?? "—"}</span>
        <span className="text-xs text-zinc-400">
          {demoLetter
            ? "Scripted letter, not recognized from a hand"
            : top
              ? `${(top.confidence * 100).toFixed(0)}% ${fewShot ? "similar" : "confidence"}`
              : fewShot
                ? "Unknown sign"
                : ""}
        </span>
      </p>
      {others.length > 0 && !demoLetter && (
        <ul className="mt-2 space-y-1.5 font-mono text-xs text-zinc-300">
          {others.map(({ gloss, confidence }) => (
            <li key={gloss} className="flex justify-between">
              <span>{gloss}</span>
              <span className="text-zinc-500">{(confidence * 100).toFixed(0)}%</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
