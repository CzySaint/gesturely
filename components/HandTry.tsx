"use client";

import { useEffect } from "react";
import { Square } from "lucide-react";
import { useGestureTracker } from "@/lib/useGestureTracker";
import { HOME } from "./home";
import { Viewfinder } from "./Viewfinder";

/** Real hand tracking on the home page. It says how many hands it sees, and claims nothing more. */
export function HandTry({ onStop }: { onStop: () => void }) {
  const tracker = useGestureTracker();
  const { startCamera, phase, packet, problem } = tracker;
  useEffect(() => void startCamera("user"), [startCamera]);
  const hands = packet?.normalized.handCount ?? 0;
  return (
    <div>
      <Viewfinder tracker={tracker} mirrored className={HOME.picture}>
        {phase === "ready" && (
          <p role="status" className="caption absolute inset-x-0 bottom-0 bg-black px-4 py-2 !text-2xl">
            {hands === 0 ? "No hand in view" : hands === 1 ? "1 hand in view" : "2 hands in view"}
          </p>
        )}
      </Viewfinder>
      <div className="mt-2 flex min-h-11 flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-soft">Each line joins two of the 21 points tracked on a hand.</p>
        {problem ? (
          <button type="button" className="key" onClick={() => void startCamera("user")}>Try again</button>
        ) : (
          <button type="button" className="key" onClick={onStop}><Square aria-hidden /> Stop</button>
        )}
      </div>
    </div>
  );
}
