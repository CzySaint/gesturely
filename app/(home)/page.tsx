import type { ReactNode } from "react";
import Link from "next/link";
import { Team } from "@/components/Credits";
import { HOME } from "@/components/home";
import { HomeIntro } from "@/components/HomeIntro";
import { OnlineBadge } from "@/components/OnlineBadge";
import { TryTracking } from "@/components/TryTracking";
import { Badge } from "@/components/ui/Badge";
import { PAGE, Section } from "@/components/ui/Layout";
import metrics from "@/config/metrics.json";
import { percent } from "@/lib/format";
import lexicon from "@/public/lexicon/manifest.json";

interface Result {
  macroF1: number;
  top1: number;
  signers: number;
  classes: number;
  thresholdReachedTarget: boolean;
}
const RESULTS = { letters: metrics.letters as Result | null, words: metrics.words as Result | null };

/** A measured score on people the model never saw, or the plain fact that there is none. */
const trained = (result: Result | null) =>
  result ? (
    <>
      {result.thresholdReachedTarget ? (
        <Badge tone="ready" icon="ok">{percent(result.top1, 1)} right</Badge>
      ) : (
        <Badge tone="caution" icon="warning">Experimental, off by default</Badge>
      )}
      <span className="block text-sm text-soft">
        {!result.thresholdReachedTarget && `${percent(result.top1, 1)} right on single frames, not reliable enough to type with. `}
        Macro-F1 {percent(result.macroF1, 1)} over {result.classes} classes, on {result.signers} signers the model never saw
      </span>
    </>
  ) : (
    <Badge tone="caution" icon="untrained">Not trained yet</Badge>
  );

const ABILITIES: { name: string; detail: string; href?: string; status: ReactNode }[] = [
  {
    name: "Hand, body and face tracking",
    detail: "Runs in the browser on a phone or laptop. Only points are used, and the picture is never saved.",
    href: "/live",
    status: <Badge tone="ready" icon="ok">Works</Badge>,
  },
  {
    name: "Signs you teach it",
    detail: "Record a sign three times and this browser recognizes it. Nobody has measured how accurate that is.",
    href: "/record?tab=teach",
    status: <Badge tone="ready" icon="ok">Works, experimental</Badge>,
  },
  {
    name: "Fingerspelled letters",
    detail: "Every letter except J and Z, which are drawn in the air. Live has a rule-based preview of those two.",
    href: "/live",
    status: trained(RESULTS.letters),
  },
  {
    name: "Everyday ASL signs",
    detail: "One sign at a time, with a pause between signs. Not continuous signing.",
    href: "/live",
    status: trained(RESULTS.words),
  },
  {
    name: "English to sign",
    detail: "Plays recordings of real signers and spells the rest letter by letter. It never draws a made-up hand.",
    href: "/live",
    status: lexicon.clips.length ? (
      <Badge tone="ready" icon="ok">{lexicon.clips.length} recordings</Badge>
    ) : (
      <Badge tone="caution" icon="untrained">No recordings yet</Badge>
    ),
  },
  {
    name: "Smoother sentences",
    detail: "Optional and online. Sends common sign names to Google’s free tier, and nothing private.",
    status: <OnlineBadge />,
  },
  {
    name: "Kenyan Sign Language",
    detail: "You can teach it KSL signs one at a time. A full pack is to be made with fluent KSL signers.",
    href: "/record?tab=teach",
    status: <Badge tone="off" icon="planned">Planned</Badge>,
  },
  {
    name: "Caption glasses",
    detail: "Captions beside the hands, so nobody looks down at a phone. The page shows how it could look.",
    href: "/simulate-glasses",
    status: <Badge tone="caution" icon="simulated">Concept, not built</Badge>,
  },
  {
    name: "Motion glove",
    detail: "Sensors for moments the camera cannot see. Nothing in the app needs one.",
    status: <Badge tone="caution" icon="simulated">Concept, not built</Badge>,
  },
];

const DATA = [
  { name: "PopSign ASL signs", by: "Georgia Tech and Deaf Professional Arts Network (Kaggle asl-signs)", license: "CC BY 4.0", use: "Planned for ASL signs", trained: metrics.words },
  { name: "ASL Fingerspelling", by: "Google (Kaggle asl-fingerspelling)", license: "CC BY 4.0", use: "Planned for ASL letters", trained: metrics.letters },
  { name: "KSL Word Based Pose Dataset", by: "Maina et al. (Zenodo 10.5281/zenodo.14974973)", license: "CC BY 4.0, files on request", use: "Not used: hand landmarks unconfirmed", trained: null },
  { name: "Task Mate Kenyan Sign Language images", by: "Zindi", license: "CC BY-SA 4.0", use: "Not used: still pictures of ten signs", trained: null },
  { name: "Open Sign Bibles, ASL and KSL", by: "bible-nlp/sign-bibles", license: "CC BY-SA 4.0", use: "Not used: research idea only", trained: null },
];

const INSIDE = [
  { href: "/demo-hub", name: "Demo", detail: "A code to open it on a phone, and a short script to follow" },
  { href: "/workspace", name: "Workspace", detail: "Every live reading, the event log, checks and training results" },
  { href: "/system-flow", name: "Pipeline", detail: "What each step is doing right now" },
];

export default function HomePage() {
  return (
    <main className={PAGE}>
      <section className={HOME.hero} aria-label="Introduction">
        <HomeIntro>
          <Link href="/live" className="key key-go px-5 text-base">Open Live</Link>
          <Link href="/record" className="key px-5 text-base">Record signs</Link>
          <Link href="/demo-hub" className="key px-5 text-base">Try it on a phone</Link>
        </HomeIntro>
        <TryTracking />
      </section>

      <div className={HOME.body}>
        <Section title="What works today">
          <ul>
            {ABILITIES.map(({ name, detail, href, status }) => (
              <li key={name} className={HOME.row}>
                <div className="min-w-0">
                  <h3 className="text-lg">{href ? <Link href={href} className="link decoration-hair hover:decoration-ink">{name}</Link> : name}</h3>
                  <p className="mt-0.5 max-w-prose text-soft">{detail}</p>
                </div>
                <div className="sm:pt-0.5">{status}</div>
              </li>
            ))}
          </ul>
        </Section>

        <div className="space-y-12">
          <Section title="Look inside">
            <ul>
              {INSIDE.map(({ href, name, detail }) => (
                <li key={href} className="border-t border-hair py-3">
                  <Link href={href} className="link">{name}</Link>
                  <p className="text-soft">{detail}</p>
                </li>
              ))}
            </ul>
          </Section>
          <Section title="Testing with Deaf communities">
            <ul>
              {["ADK", "Angie’s Smile Foundation"].map((name) => (
                <li key={name} className="flex flex-wrap justify-between gap-3 border-t border-hair py-2.5">
                  {name} <Badge tone="off" icon="planned">Planned</Badge>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-sm text-soft">
              No sessions have taken place, and no fluent signer has reviewed the sign list.
            </p>
          </Section>
          <Team />
        </div>

        <Section title="Datasets and licenses" className="lg:col-span-2">
          <table className="w-full text-left text-sm">
            <thead className="sr-only sm:not-sr-only">
              <tr className="text-soft">
                <th scope="col" className="py-1.5 pr-6 font-normal">Dataset</th>
                <th scope="col" className="py-1.5 pr-6 font-normal">License</th>
                <th scope="col" className="py-1.5 font-normal">Use here</th>
              </tr>
            </thead>
            <tbody>
              {DATA.map(({ name, by, license, use, trained }) => (
                <tr key={name} className="block border-t border-hair py-2.5 align-top sm:table-row sm:py-0">
                  <td className="block sm:table-cell sm:py-2.5 sm:pr-6"><strong>{name}</strong><span className="block text-soft [overflow-wrap:anywhere]">{by}</span></td>
                  <td className="block sm:table-cell sm:py-2.5 sm:pr-6">{license}</td>
                  <td className="block sm:table-cell sm:py-2.5">{trained ? "Used in training" : use}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      </div>
    </main>
  );
}
