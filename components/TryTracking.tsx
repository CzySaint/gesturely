"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { Camera } from "lucide-react";
import { HOME } from "./home";
import { SkeletonGroup, Skeleton } from "./ui/Skeleton";
import { FrameLines } from "./Viewfinder";

// The tracker code is fetched only when someone presses the key.
const HandTry = dynamic(() => import("./HandTry").then(({ HandTry }) => HandTry), {
  ssr: false,
  loading: () => (
    <SkeletonGroup label="the tracker" className={`optic rounded-[6px] ${HOME.picture}`}>
      <Skeleton className="h-full w-full" />
    </SkeletonGroup>
  ),
});

/** The product itself in the first screen: real tracking, started by the visitor. */
export function TryTracking() {
  const [started, setStarted] = useState(false);
  if (started) return <HandTry onStop={() => setStarted(false)} />;
  return (
    <div>
      <div className={`optic relative overflow-hidden rounded-[6px] ${HOME.picture}`}>
        <FrameLines />
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-6 px-[14%] text-center">
          <p className="caption !text-[clamp(1.5rem,1.1rem+1.8vw,2.5rem)]">See what it sees</p>
          <button type="button" className="key" onClick={() => setStarted(true)}><Camera aria-hidden /> Try hand tracking here</button>
        </div>
      </div>
      <p className="mt-2 min-h-11 text-sm text-soft">Uses your camera. The first time, it downloads the hand tracker. Nothing is recorded or sent.</p>
    </div>
  );
}
