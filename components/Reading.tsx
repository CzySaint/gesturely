import { formatMs, NONE, percent } from "@/lib/format";
import type { PredictionResult } from "@/lib/predictor";
import type { ModelState } from "@/lib/useRecognizer";
import { Badge } from "./ui/Badge";
import { Skeleton } from "./ui/Skeleton";

/** The top three answers with real scores. Empty when there is no answer: nothing is guessed. */
export function CandidateBars({ result, loading = false }: { result: PredictionResult; loading?: boolean }) {
  const similar = result.source === "few-shot-local";
  return (
    <ol aria-label="Top three answers" className="space-y-2">
      {Array.from({ length: 3 }, (_, i) => {
        const candidate = result.candidates[i];
        return (
          <li key={i} className="grid min-h-7 grid-cols-[minmax(0,7rem)_1fr_3rem] items-center gap-3">
            {loading ? (
              <Skeleton className="h-4 w-16" />
            ) : (
              <span className={`truncate ${i === 0 && candidate ? "text-lg font-bold" : "text-soft"}`} title={candidate?.gloss}>{candidate?.gloss ?? (i === 0 ? "No answer" : NONE)}</span>
            )}
            <span aria-hidden className="h-2.5 bg-hair">
              {candidate && <span className="block h-full origin-left rounded-r-[4px] bg-data" style={{ transform: `scaleX(${candidate.confidence})` }} />}
            </span>
            <span className="text-right font-mono text-sm">
              {candidate && percent(candidate.confidence)}
              {candidate && <span className="sr-only"> {similar ? "similar" : "confidence"}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** What the recognizer thinks the current sign is, and which recognizer said so. */
export function Reading({ result, model, demoLetter }: { result: PredictionResult; model: ModelState; demoLetter: string | null }) {
  const taught = result.source === "few-shot-local";
  return (
    <section aria-label="Current reading">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base">Current reading</h2>
        {demoLetter ? (
          <Badge tone="caution" icon="simulated">Simulated</Badge>
        ) : taught ? (
          <Badge tone="caution" icon="warning">Your sign, not benchmarked</Badge>
        ) : result.source === "onnx-local" ? (
          <Badge tone="ready" icon="ok">On this device, {formatMs(result.latencyMs)}</Badge>
        ) : model.status === "loading" ? (
          <Badge tone="off" icon="busy">Loading model</Badge>
        ) : (
          <Badge tone="off" icon="untrained">{model.status === "ready" ? "Waiting for a hand" : "No model"}</Badge>
        )}
      </div>
      {demoLetter ? (
        <p>
          <strong className="text-3xl">{demoLetter}</strong> <span className="text-sm text-soft">Scripted letter, not read from a hand</span>
        </p>
      ) : taught && !result.candidates.length ? (
        <p className="min-h-[6.25rem] text-lg">Unknown sign. <span className="text-sm text-soft">It is not close enough to any sign you taught.</span></p>
      ) : (
        <CandidateBars result={result} loading={model.status === "loading"} />
      )}
    </section>
  );
}
