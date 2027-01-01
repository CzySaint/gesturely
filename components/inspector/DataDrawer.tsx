"use client";

import type { RefObject } from "react";
import dynamic from "next/dynamic";
import { X } from "lucide-react";
import type { InspectorSource } from "@/lib/inspector";
import { SkeletonGroup, SkeletonRows } from "../ui/Skeleton";

export const DRAWER_ID = "live-data";

// Most people never open it, so its code is fetched only when they do.
const Inspector = dynamic(() => import("./Inspector").then(({ Inspector }) => Inspector), {
  ssr: false,
  loading: () => (
    <SkeletonGroup label="live data" className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,16.5rem),1fr))] gap-8">
      <SkeletonRows rows={6} />
      <SkeletonRows rows={6} />
      <SkeletonRows rows={6} />
    </SkeletonGroup>
  ),
});

/** The inspector in a panel at the bottom, below the camera picture. Escape closes it. */
export function DataDrawer({ source, onClose, className = "bottom-0 z-30" }: {
  source: RefObject<InspectorSource>;
  onClose: () => void;
  className?: string;
}) {
  return (
    <section
      id={DRAWER_ID}
      aria-label="Live data"
      onKeyDown={(event) => event.key === "Escape" && onClose()}
      className={`fixed inset-x-0 flex h-[44dvh] flex-col border-t-[1.5px] border-ink bg-panel ${className}`}
    >
      <div className="flex items-center justify-between gap-3 border-b border-hair px-4 py-2 sm:px-5">
        <h2>Live data</h2>
        <button type="button" className="key min-h-10" onClick={onClose}><X aria-hidden /> Close</button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">
        <Inspector source={source} />
      </div>
    </section>
  );
}
