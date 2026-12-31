"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Check, Copy, ExternalLink, QrCode, Smartphone } from "lucide-react";

const JUDGE_STEPS = [
  {
    step: "1",
    title: "Scan with any phone camera",
    detail:
      "The QR code opens the live translator.",
  },
  {
    step: "2",
    title: "Tap Start camera, or choose Demo",
    detail:
      "Live tracks your real hands on the phone. Demo plays a scripted cartoon hand, clearly marked as a simulation.",
  },
  {
    step: "3",
    title: "Try both directions",
    detail:
      "Tap Speak to hear the sentence, or Reply in sign to turn typed English into recorded signs. The page says so when no trained model is loaded.",
  },
];

export default function DemoHubPage() {
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(window.location.origin);
    }
  }, []);

  const targetUrl = `${origin}/live`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(targetUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <main className="bg-optical-grid min-h-[calc(100dvh-3.5rem)] px-4 py-8 sm:px-6 sm:py-12">
      <div className="mx-auto max-w-5xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/35 bg-cyan-400/10 px-3 py-1 font-mono text-xs text-cyan-300">
              <QrCode className="h-3.5 w-3.5" />
              Phone demo
            </div>
            <h1 className="mt-3 text-2xl font-bold tracking-tight text-zinc-50 sm:text-4xl">
              Open Gesturely on a phone
            </h1>
            <p className="mt-2 max-w-xl text-sm text-zinc-400 sm:text-base">
              Scan the code to open the translator. Nothing to install.
            </p>
          </div>
        </div>

        <div className="mt-8 grid gap-6 lg:grid-cols-[360px_1fr]">
          {/* QR Card */}
          <section className="flex flex-col items-center rounded-2xl border border-zinc-800 bg-zinc-900/75 p-6 text-center">
            <div className="rounded-2xl border border-cyan-400/35 bg-white p-4 shadow-[0_0_40px_rgba(34,211,238,0.12)]">
              {origin && (
                <QRCodeSVG
                value={targetUrl}
                size={240}
                level="M"
                bgColor="#ffffff"
                fgColor="#09090b"
              />
              )}
            </div>

            <p className="mt-4 font-mono text-xs text-zinc-400">Address</p>
            <div className="mt-1.5 w-full truncate rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-cyan-300">
              {targetUrl}
            </div>

            <div className="mt-4 flex w-full gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-xs font-semibold text-zinc-100 transition-colors hover:border-cyan-400/50 hover:text-cyan-300"
              >
                {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                <span>{copied ? "Copied Link" : "Copy Link"}</span>
              </button>

              <Link
                href="/live"
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-cyan-400 px-3 py-2.5 text-xs font-semibold text-zinc-950 hover:bg-cyan-300"
              >
                <ExternalLink className="h-4 w-4" />
                <span>Open /live</span>
              </Link>
            </div>
          </section>

          {/* 3-Step Guide + Mobile HTTPS Note */}
          <section className="flex flex-col justify-between gap-4">
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/75 p-6">
              <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                <Smartphone className="h-4 w-4 text-cyan-400" />
                <h2>How to try it</h2>
              </div>

              <ol className="mt-5 space-y-4">
                {JUDGE_STEPS.map((item) => (
                  <li
                    key={item.step}
                    className="flex gap-3.5 rounded-xl border border-zinc-800/90 bg-zinc-950/80 p-4"
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-cyan-400/15 font-mono text-xs font-bold text-cyan-300 ring-1 ring-cyan-400/35">
                      {item.step}
                    </span>
                    <div>
                      <h3 className="text-sm font-semibold text-zinc-100">{item.title}</h3>
                      <p className="mt-1 text-xs leading-relaxed text-zinc-400">{item.detail}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>

            <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 text-xs text-zinc-300">
              <span className="font-semibold text-cyan-300">HTTPS Camera Note:</span> Mobile
              browsers require HTTPS (or <code className="font-mono text-zinc-200">localhost</code>)
              for rear-camera access. When deployed to Vercel, this QR code automatically points to
              your live HTTPS URL.
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
