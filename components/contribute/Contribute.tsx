"use client";

import { useCallback, useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import { Notice } from "@/components/ui/Notice";
import type { ContributeStatus } from "@/lib/contribute/contract";
import { clearQueue } from "@/lib/contribute/queue";
import { ContributeBody } from "@/components/skeletons";
import { ConsentForm, type Receipt } from "./ConsentForm";
import { ReceiptCard } from "./ReceiptCard";
import { Studio } from "./Studio";

/** Notice and consent, then the withdrawal code, then recording. The server decides which step is next. */
export function Contribute() {
  const [status, setStatus] = useState<ContributeStatus | "offline" | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/contribute/status", { cache: "no-store" });
      setStatus(response.ok ? await response.json() : "offline");
    } catch {
      setStatus("offline");
    }
  }, []);
  useEffect(() => void load(), [load]);

  if (!status) return <ContributeBody />;
  const again = <button type="button" className="key" onClick={() => { setStatus(null); void load(); }}><RotateCcw aria-hidden /> Try again</button>;
  if (status === "offline") {
    return <div className="max-w-2xl pb-16"><Notice kind="error" title="Contributions cannot be reached" action={again}><p>Check your connection. Clips that were not sent yet are still kept in this browser.</p></Notice></div>;
  }
  if (status.mode === "off") {
    return <div className="max-w-2xl pb-16"><Notice kind="caution" title="Contributions are not open yet"><p>This site has no private storage set up, so nothing can be recorded for sending. You can record for yourself on the Record page, where everything stays in your browser.</p></Notice></div>;
  }
  if (receipt) return <ReceiptCard receipt={receipt} onDone={() => setReceipt(null)} />;
  if (!status.open && !status.contributor) {
    return <div className="max-w-2xl pb-16"><Notice kind="caution" title="The storage is full"><p>The project’s free storage has no room for new clips, so new contributions are paused. Thank you for wanting to help.</p></Notice></div>;
  }

  const restart = () => {
    setStatus({ ...status, contributor: null });
    window.scrollTo({ top: 0 });
  };
  return (
    <>
      {status.contributor && status.storage !== "ok" && (
        <div className="mb-5"><Notice kind="caution" title={status.storage === "full" ? "The storage is full" : "The storage is almost full"}><p>{status.storage === "full" ? "New clips cannot be sent for now." : "The project uses free storage with a fixed limit. Record the first prompts in the list, they are needed most."}</p></Notice></div>
      )}
      {status.contributor ? (
        <Studio
          contributor={status.contributor}
          local={status.mode === "local"}
          onLocked={restart}
          onLeave={() => void fetch("/api/contribute/consent", { method: "DELETE" }).then(restart, restart)}
        />
      ) : (
        <ConsentForm
          inviteRequired={status.inviteRequired}
          onAgreed={(saved, language) => {
            // Anything still waiting here belongs to an earlier consent, perhaps of another person.
            void clearQueue().catch(() => {});
            setReceipt(saved);
            setStatus({ ...status, contributor: { language, sent: 0, counts: {} } });
            window.scrollTo({ top: 0 });
          }}
        />
      )}
    </>
  );
}
