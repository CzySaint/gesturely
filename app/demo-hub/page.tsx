"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Check, ClipboardList, Copy, ExternalLink } from "lucide-react";
import metrics from "@/config/metrics.json";
import { DeviceCheck } from "@/components/DeviceCheck";
import { CARD, PRIMARY, SECONDARY } from "@/components/ui";

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/$/, "");

const SCRIPT = [
  {
    say: "HELLO",
    needs: "letters",
    title: "Fingerspell a word",
    steps: "On Live, choose Letters and start the camera. Spell H-E-L-L-O, holding each letter still. Bounce your hand for the second L.",
    expect: "HELLO appears one letter at a time. Tap Speak to hear it.",
  },
  {
    say: "MOTHER · HOME",
    needs: "taught",
    title: "Teach it two signs, then use them",
    steps: "On Dataset, open Teach a Sign and record each sign three times. Then open Live, choose Signs, and make both with a pause between them.",
    expect: "Each sign you taught appears, marked as custom. A sign you did not teach should show as unknown.",
  },
  {
    say: "“Thank you, see you tomorrow.”",
    needs: "nothing",
    title: "Reply from English",
    steps: "On Live, open Reply in sign and type the sentence.",
    expect: "Recorded signs play where they exist. Anything else is spelled A–Z, and letters without a recording are marked as missing.",
  },
] as const;

export default function DemoHubPage() {
  const [origin, setOrigin] = useState(SITE_URL);
  const [copied, setCopied] = useState(false);
  useEffect(() => setOrigin((current) => current || window.location.origin), []);

  const url = origin ? `${origin}/live` : "";
  const localOnly = /^https?:\/\/(localhost|127\.|\[::1\])/.test(origin);
  const insecure = origin.startsWith("http://") && !localOnly;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-zinc-50 sm:text-4xl">Try Gesturely on a phone</h1>
        <p className="mt-2 max-w-xl text-sm text-zinc-400">Scan the code, allow the camera, and follow the script. Nothing to install.</p>
      </header>

      <div className="grid gap-6 lg:grid-cols-[340px_1fr] lg:items-start">
        <section className={`${CARD} text-center`}>
          <div className="mx-auto w-fit rounded-2xl bg-white p-4">
            {url && <QRCodeSVG value={url} size={232} level="M" bgColor="#ffffff" fgColor="#09090b" title={`QR code for ${url}`} />}
          </div>
          <p className="mt-3 break-all font-mono text-xs text-cyan-300">{url}</p>
          {(localOnly || insecure) && (
            <p role="alert" className="mt-2 text-left text-xs leading-relaxed text-amber-200">
              {localOnly
                ? "This address only works on this computer. Deploy the app, or set NEXT_PUBLIC_SITE_URL, before showing the code."
                : "Phones block the camera on addresses without HTTPS."}
            </p>
          )}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" onClick={copy} className={SECONDARY}>
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? "Copied" : "Copy link"}
            </button>
            <Link href="/live" className={PRIMARY}><ExternalLink className="h-4 w-4" /> Open Live</Link>
          </div>
        </section>

        <div className="space-y-6">
          <section className={CARD}>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <ClipboardList className="h-4 w-4 text-cyan-400" /> Judge test script
            </h2>
            <ol className="mt-3 space-y-3">
              {SCRIPT.map(({ say, needs, title, steps, expect }, i) => (
                <li key={title} className="rounded-xl border border-zinc-800 bg-zinc-950 p-4">
                  <h3 className="text-sm font-semibold text-zinc-100">{i + 1}. {title}</h3>
                  <p className="mt-1 font-mono text-lg font-bold text-cyan-300">{say}</p>
                  <p className="mt-2 text-xs leading-relaxed text-zinc-300">{steps}</p>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-400"><strong className="text-zinc-300">Expect:</strong> {expect}</p>
                  {needs === "letters" && !metrics.letters && (
                    <p className="mt-2 text-xs text-amber-200">
                      Not possible yet: the letter model is not trained. Live will track your hand but type nothing.
                    </p>
                  )}
                </li>
              ))}
            </ol>
          </section>
          <DeviceCheck stage="letters" title="Test this device" />
        </div>
      </div>
    </main>
  );
}
