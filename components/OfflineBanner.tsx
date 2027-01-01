"use client";

import { useEffect, useState } from "react";
import { useOffline } from "@/lib/health";
import { Badge } from "./ui/Badge";
import { PAGE } from "./ui/Layout";

/** Says what still works without a connection, and lets people check again. */
export function OfflineBanner() {
  const offline = useOffline();
  const [check, setCheck] = useState<"idle" | "checking" | "still offline" | "back">("idle");
  useEffect(() => setCheck("idle"), [offline]);
  if (!offline || check === "back") return null;

  const retry = async () => {
    setCheck("checking");
    // The browser's own flag can lag, so ask the server. The time limit ends the wait.
    const answer = await fetch("/api/health", { cache: "no-store", signal: AbortSignal.timeout(6000) }).catch(() => null);
    setCheck(answer?.ok ? "back" : "still offline");
  };
  return (
    <div role="status" className="border-b border-hair bg-panel">
      <div className={`${PAGE} flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-sm`}>
        <Badge tone="caution" icon="offline">Offline</Badge>
        <p className="min-w-0 flex-1 basis-64">
          Pages and trackers you have already opened still work. Sentence polish and the cloud voice are off.
        </p>
        <button type="button" className="key min-h-9 py-1" disabled={check === "checking"} onClick={retry}>
          {check === "checking" ? "Checking…" : check === "still offline" ? "Still offline. Check again" : "Check again"}
        </button>
      </div>
    </div>
  );
}
