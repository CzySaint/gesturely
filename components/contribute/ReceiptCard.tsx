"use client";

import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { CopyButton } from "@/components/ui/CopyButton";
import { termsText } from "@/lib/contribute/terms";
import { download } from "@/lib/format";
import type { Receipt } from "./ConsentForm";

const receiptText = ({ withdrawalCode, termsVersion, termsSha256 }: Receipt) =>
  [
    "Gesturely contribution receipt", "", `Withdrawal code: ${withdrawalCode}`, `Withdraw at: ${location.origin}/contribute/withdraw`,
    `Agreed on: ${new Date().toISOString()}`, `Notice version: ${termsVersion}`, `Notice SHA-256: ${termsSha256}`, "",
    "Anyone with this code can delete your contribution. Keep it private.", "", "The notice you agreed to:", "", termsText(),
  ].join("\n");

/** The code is shown once: the server keeps only its hash. */
export function ReceiptCard({ receipt, onDone }: { receipt: Receipt; onDone: () => void }) {
  const [saved, setSaved] = useState(false);
  const heading = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <section aria-label="Withdrawal code" className="max-w-2xl space-y-5 border-t-[1.5px] border-ink pb-16 pt-4">
      <h2 ref={heading} tabIndex={-1} className="text-2xl outline-none">Save your withdrawal code</h2>
      <p>With it you can delete everything you send, at any time and from any device. It is shown only now, because we store no name or email to find you by.</p>
      <p className="optic rounded-[6px] px-4 py-5 text-center font-mono text-lg font-bold [overflow-wrap:anywhere] sm:text-2xl">{receipt.withdrawalCode}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="key" onClick={() => download("gesturely-receipt.txt", [receiptText(receipt)], "text/plain")}><Download aria-hidden /> Save receipt and notice</button>
        <CopyButton label="Copy code" text={() => receipt.withdrawalCode} />
      </div>
      <label className="flex gap-3 border-y border-hair bg-panel px-3 py-3">
        <input type="checkbox" checked={saved} onChange={(event) => setSaved(event.target.checked)} className="h-6 w-6 shrink-0 accent-ink" />
        I have saved the code
      </label>
      <button type="button" className="key key-go w-full sm:w-auto" disabled={!saved} onClick={onDone}>Start recording</button>
    </section>
  );
}
