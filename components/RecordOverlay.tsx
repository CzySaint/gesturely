import type { RecorderState } from "@/lib/useTakeRecorder";

const RADIUS = 54;

/** 3-2-1 before recording, then a band that says what to do. The hands stay visible throughout. */
export function RecordOverlay({ state, motion }: { state: RecorderState; motion: boolean }) {
  if (state.phase === "countdown") {
    return (
      <div role="status" className="absolute inset-0 flex items-center justify-center bg-black/45">
        <div className="relative h-36 w-36">
          <svg viewBox="0 0 120 120" aria-hidden className="h-full w-full -rotate-90">
            <circle cx="60" cy="60" r={RADIUS} className="fill-black stroke-hair" strokeWidth="8" />
            <circle key={state.secondsLeft} cx="60" cy="60" r={RADIUS} pathLength={1} strokeDasharray="1" className="ring-second fill-none stroke-key" strokeWidth="8" />
          </svg>
          <span className="absolute inset-0 flex items-center justify-center text-6xl font-bold">
            <span className="sr-only">Recording {state.label} in </span>{state.secondsLeft}
          </span>
        </div>
      </div>
    );
  }
  if (state.phase !== "recording") return null;
  return (
    <div className="absolute inset-0 border-[6px] border-error">
      <p role="status" className="absolute inset-x-0 bottom-0 flex flex-wrap items-baseline justify-between gap-x-4 bg-black px-4 py-2">
        <strong className="text-2xl">Recording. Sign {state.label} now</strong>
        <span className="text-sm text-soft">{motion ? "Pause to finish" : "Hold still"}</span>
      </p>
      <span aria-hidden className="absolute right-2 top-10 rounded-[4px] bg-black px-2 py-1 font-mono text-xs">{state.frames} frames</span>
    </div>
  );
}
