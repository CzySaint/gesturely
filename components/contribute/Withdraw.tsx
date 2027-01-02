"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { Notice } from "@/components/ui/Notice";
import { Section } from "@/components/ui/Layout";
import type { ContributeStatus } from "@/lib/contribute/contract";
import { clearQueue } from "@/lib/contribute/queue";
import { CONTACT } from "@/lib/contribute/terms";

interface Done {
  clips: number;
  waiting: number;
  exported: number;
  already: boolean;
}
const clips = (count: number) => (count === 1 ? "1 clip" : `${count} clips`);

export function Withdraw() {
  const [code, setCode] = useState("");
  const [linked, setLinked] = useState<number | null>(null);
  const [confirming, setConfirming] = useState<"code" | "browser" | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    void fetch("/api/contribute/status", { cache: "no-store" })
      .then((response) => (response.ok ? (response.json() as Promise<ContributeStatus>) : null))
      .then((status) => setLinked(status?.contributor?.sent ?? null), () => {});
  }, []);

  const withdraw = async (by: "code" | "browser") => {
    if (confirming !== by) return setConfirming(by);
    setBusy(true);
    setProblem(null);
    try {
      const response = await fetch("/api/contribute/withdraw", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(by === "code" ? { code } : { thisBrowser: true }),
      });
      const answer = await response.json();
      if (!response.ok) return setProblem(response.status === 400 ? "That is not a full code. It starts with GEST and has 24 letters and digits." : answer.error);
      if (linked !== null) await clearQueue().catch(() => {});
      setDone(answer);
    } catch {
      setProblem("The server could not be reached, so nothing has changed yet. Try again when you are connected.");
    } finally {
      setBusy(false);
      setConfirming(null);
    }
  };

  if (done) {
    return (
      <section aria-label="Result" role="status" className="max-w-2xl space-y-3 border-t-[1.5px] border-ink pb-16 pt-4">
        <h2 className="text-2xl">{done.already ? "This was already withdrawn" : "Your consent has ended"}</h2>
        {!done.already && (
          <p>
            {done.clips === 0 ? "No clips had been sent." : done.waiting === 0
              ? `${clips(done.clips)} withdrawn. The videos and points are deleted from the storage.`
              : `${clips(done.clips)} withdrawn. Not every file could be deleted right now, so the rest is marked and deleted automatically, at the latest with the daily clean-up.`}
          </p>
        )}
        {done.exported > 0 && <p>{clips(done.exported)} had already been exported for training. They are marked for removal from those copies, and left out of every later export. A model that was already trained cannot unlearn them.</p>}
        <p className="text-soft">We keep only the record that you agreed and withdrew, without any details about you.</p>
        <p><Link href="/" className="link">Back to the overview</Link></p>
      </section>
    );
  }

  return (
    <div className="grid max-w-5xl gap-x-12 gap-y-9 pb-16 lg:grid-cols-2">
      <form onSubmit={(event) => { event.preventDefault(); void withdraw("code"); }} className="min-w-0">
        <Section title="With your withdrawal code">
          <label className="block text-sm">
            Code from your receipt
            <input value={code} onChange={(event) => { setCode(event.target.value); setConfirming(null); }} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={80} placeholder="GEST-…" className="field mt-1 font-mono" />
          </label>
          <button type="submit" disabled={busy || code.trim().length < 10} className="key key-danger mt-3 w-full"><Trash2 aria-hidden /> {busy ? "Deleting…" : confirming === "code" ? "Really withdraw and delete everything?" : "Withdraw and delete"}</button>
        </Section>
        {problem && <div className="mt-4"><Notice kind="error" title="Not withdrawn"><p>{problem}</p></Notice></div>}
      </form>
      <div className="min-w-0 space-y-9">
        {linked !== null && (
          <Section title="From this browser">
            <p className="text-sm text-soft">This browser was used to contribute{linked > 0 && ` ${clips(linked)}`}, so no code is needed.</p>
            <button type="button" disabled={busy} onClick={() => void withdraw("browser")} className="key key-danger mt-3 w-full"><Trash2 aria-hidden /> {confirming === "browser" ? "Really withdraw and delete everything?" : "Withdraw what this browser sent"}</button>
          </Section>
        )}
        <Section title="What happens">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>Your videos and points are deleted from the storage.</li>
            <li>Your region, signing level and signing hand are erased.</li>
            <li>Your clips are left out of every later export, and marked for removal from earlier ones.</li>
            <li>Models that were already trained cannot unlearn your clips.</li>
          </ul>
          <p className="mt-3 text-sm text-soft [overflow-wrap:anywhere]">Lost your code? Write to {CONTACT}. Without a code or this browser we may not be able to tell which clips are yours.</p>
        </Section>
      </div>
    </div>
  );
}
