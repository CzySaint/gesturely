"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Team } from "@/components/Credits";
import { DEMO } from "@/components/demo";
import { HEADERS } from "@/components/headers";
import { DeviceCheck } from "@/components/DeviceCheck";
import { Badge } from "@/components/ui/Badge";
import { CopyButton } from "@/components/ui/CopyButton";
import { PAGE, PageHeader, Section } from "@/components/ui/Layout";
import { Notice } from "@/components/ui/Notice";
import { Skeleton, SkeletonGroup } from "@/components/ui/Skeleton";
import metrics from "@/config/metrics.json";
import { isExperimental } from "@/lib/onnxPredictor";

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/$/, "");

const SCRIPT = [
  {
    say: "HELLO",
    needsLetters: true,
    steps: "On Live, choose Letters and spell it, holding each letter still and bouncing your hand for the second L.",
    expect: "The word builds up letter by letter.",
  },
  {
    say: "MOTHER, HOME",
    needsLetters: false,
    steps: "On Record, open Teach a sign and record each one three times, then make both on Live under Signs.",
    expect: "Each sign appears, marked as yours. A sign you did not teach stays unknown.",
  },
  {
    say: "“Thank you, see you tomorrow.”",
    needsLetters: false,
    steps: "On Live, open Reply in sign and type it.",
    expect: "Recorded signs play. Everything else is spelled, and missing recordings are marked.",
  },
];

export default function DemoHubPage() {
  const [origin, setOrigin] = useState(SITE_URL);
  useEffect(() => setOrigin((current) => current || window.location.origin), []);
  const url = origin ? `${origin}/live` : "";
  const localOnly = /^https?:\/\/(localhost|127\.|\[::1\])/.test(origin);
  const insecure = origin.startsWith("http://") && !localOnly;

  return (
    <main className={PAGE}>
      <PageHeader {...HEADERS.demo} />
      <div className={DEMO.grid}>
        <section aria-label="Code for your phone">
          <div className={DEMO.code}>
            {url ? (
              <QRCodeSVG value={url} level="M" marginSize={0} bgColor="#ffffff" fgColor="#000000" title={`QR code for ${url}`} className="h-full w-full" />
            ) : (
              <SkeletonGroup label="the code" className="h-full"><Skeleton className="h-full w-full" /></SkeletonGroup>
            )}
          </div>
          <p className="mt-3 min-h-6 text-lg font-semibold [overflow-wrap:anywhere]">{url}</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <CopyButton label="Copy link" text={() => url} disabled={!url} />
            <Link href="/live" className="key">Open Live here</Link>
          </div>
          {(localOnly || insecure) && (
            <div className="mt-4">
              <Notice kind="caution" title={localOnly ? "This code only works on this computer" : "Phones will block the camera"}>
                <p>
                  {localOnly
                    ? "Publish the site, or set NEXT_PUBLIC_SITE_URL to its https:// address, before you show the code."
                    : "The camera needs an https:// address. Publish the site, or set NEXT_PUBLIC_SITE_URL."}
                </p>
              </Notice>
            </div>
          )}
        </section>

        <div className="min-w-0 space-y-10">
          <Section title="Script for judges">
            <ol>
              {SCRIPT.map(({ say, needsLetters, steps, expect }, i) => (
                <li key={say} className="grid grid-cols-[2.5rem_minmax(0,1fr)] border-t border-hair py-4">
                  <span aria-hidden className="text-2xl font-bold">{i + 1}</span>
                  <div>
                    <h3 className="text-2xl">{say}</h3>
                    <p className="mt-1.5 max-w-prose">{steps}</p>
                    <p className="mt-1 max-w-prose text-soft">{expect}</p>
                    {needsLetters && (!metrics.letters || isExperimental("letters")) && (
                      <p className="mt-2"><Badge tone="caution" icon="untrained">{metrics.letters ? "Needs Experimental letters switched on in Live, and will make mistakes" : "Not possible yet: the letter model is not trained"}</Badge></p>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </Section>
          <DeviceCheck stage="letters" title="Check this device" />
          <Team />
        </div>
      </div>
    </main>
  );
}
