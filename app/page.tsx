import Link from "next/link";
import { Activity, ArrowUpRight, Camera, Cpu, Database, Glasses, LayoutPanelLeft, QrCode, Radio } from "lucide-react";
import { OnlineStatus } from "@/components/OnlineStatus";
import metrics from "@/config/metrics.json";

const LAYERS = [
  {
    title: "Software core",
    badge: "Working",
    icon: Cpu,
    accent: "border-cyan-400/30 text-cyan-300",
    description:
      "Tracks hands, face and body in the browser, turns them into size-independent numbers, and recognizes signs on the device once a model is trained.",
  },
  {
    title: "Glasses for parents",
    badge: "Concept",
    icon: Glasses,
    accent: "border-zinc-700 text-zinc-300",
    description:
      "Captions floating beside the child's hands, so nobody looks down at a phone. The app simulates the view; no glasses have been built.",
  },
  {
    title: "Motion glove for children",
    badge: "Concept",
    icon: Radio,
    accent: "border-zinc-700 text-zinc-300",
    description:
      "Finger and wrist sensors for moments the camera cannot see. No glove has been built, and none is needed to use the app.",
  },
];

const PAGES = [
  { href: "/live", title: "Live translator", icon: Camera, description: "Letters and signs to text and speech, plus replies shown in sign." },
  { href: "/record", title: "Dataset studio", icon: Database, description: "Record consented signing as landmarks, or teach the app your own sign." },
  { href: "/workspace", title: "Telemetry", icon: LayoutPanelLeft, description: "Measured speed, coordinates, model output and commit states." },
  { href: "/system-flow", title: "System flow", icon: Activity, description: "What each step of the pipeline is doing right now." },
  { href: "/simulate-glasses", title: "Glasses concept", icon: Glasses, description: "How captions could look through future glasses." },
  { href: "/demo-hub", title: "Phone demo", icon: QrCode, description: "A QR code that opens the translator on a phone." },
];

const STAGES = [
  { name: "Letters (A–Z)", result: metrics.letters },
  { name: "Signs (words)", result: metrics.words },
] as {
  name: string;
  result: { macroF1: number; signers: number; classes: number; onnxBytes: number } | null;
}[];

const DATA = [
  { name: "PopSign ASL signs, Georgia Tech and Deaf Professional Arts Network (Kaggle asl-signs)", license: "CC BY 4.0", use: "Planned for ASL signs", trained: metrics.words },
  { name: "Google ASL Fingerspelling (Kaggle asl-fingerspelling)", license: "CC BY 4.0", use: "Planned for ASL letters", trained: metrics.letters },
  { name: "KSL Word Based Pose Dataset, Maina et al. (Zenodo 10.5281/zenodo.14974973)", license: "CC BY 4.0, files on request", use: "Not used: hand landmarks unconfirmed", trained: null },
  { name: "Task Mate Kenyan Sign Language images (Zindi)", license: "CC BY-SA 4.0", use: "Not used: still pictures of ten signs", trained: null },
  { name: "Open Sign Bibles, ASL and Kenyan Sign Language (bible-nlp/sign-bibles)", license: "CC BY-SA 4.0", use: "Not used: research idea only", trained: null },
];

export default function HomePage() {
  return (
    <main className="bg-optical-grid">
      <div className="mx-auto max-w-7xl space-y-10 px-4 py-10 sm:px-6 sm:py-14">
        <section className="grid gap-8 rounded-2xl border border-zinc-800 bg-zinc-950/85 p-6 sm:p-10 lg:grid-cols-[1.35fr_0.85fr] lg:items-center">
          <div>
            <p className="font-mono text-xs text-cyan-300">ASL first · KSL pack planned · Prototype</p>
            <h1 className="mt-4 text-3xl font-bold tracking-tight text-zinc-50 sm:text-5xl sm:leading-[1.08]">
              Eye-level sign translation for Deaf children, parents, and friends.
            </h1>
            <p className="mt-4 max-w-2xl text-base leading-relaxed text-zinc-300 sm:text-lg">
              Gesturely runs in a phone or laptop browser and keeps video on the device. It starts
              with American Sign Language. You can teach it Kenyan signs one at a time today; a full
              Kenyan Sign Language pack is planned with fluent KSL signers.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link href="/live" className="inline-flex items-center gap-2 rounded-xl bg-cyan-400 px-5 py-3 text-sm font-semibold text-zinc-950 hover:bg-cyan-300">
                <Camera className="h-4 w-4" /> Open the translator
              </Link>
              <Link href="/record" className="inline-flex items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-5 py-3 text-sm font-semibold text-zinc-100 hover:border-cyan-400/50">
                <Database className="h-4 w-4" /> Teach it a sign
              </Link>
            </div>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/75 p-5">
            <h2 className="text-sm font-semibold text-zinc-100">Recognition accuracy</h2>
            <dl className="mt-3 space-y-3 text-sm">
              {STAGES.map(({ name, result }) => (
                <div key={name} className="flex items-baseline justify-between gap-3 border-t border-zinc-800 pt-3">
                  <dt className="text-zinc-300">{name}</dt>
                  <dd className="text-right font-mono text-zinc-50">
                    {result ? `${(result.macroF1 * 100).toFixed(1)}% macro-F1` : "Not trained yet"}
                    {result && (
                      <span className="block text-[11px] text-zinc-500">
                        {result.classes} classes · {(result.onnxBytes / 1_000_000).toFixed(1)} MB · {result.signers} unseen signers
                      </span>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-xs text-zinc-500">
              Filled in only from tests on signers the model has never seen.
            </p>
            <OnlineStatus />
          </div>
        </section>

        <section aria-labelledby="layers">
          <h2 id="layers" className="text-xl font-semibold text-zinc-50">Software now, hardware later</h2>
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            {LAYERS.map(({ title, badge, icon: Icon, accent, description }) => (
              <article key={title} className="rounded-xl border border-zinc-800 bg-zinc-900/65 p-5">
                <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] ${accent}`}>
                  <Icon className="h-3 w-3" /> {badge}
                </span>
                <h3 className="mt-3 text-lg font-semibold text-zinc-50">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-zinc-300">{description}</p>
              </article>
            ))}
          </div>
        </section>

        <section aria-labelledby="credits" className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/65 p-5">
            <h2 id="credits" className="text-base font-semibold text-zinc-50">Datasets and licenses</h2>
            <ul className="mt-3 divide-y divide-zinc-800 text-sm">
              {DATA.map(({ name, license, use, trained }) => (
                <li key={name} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2.5">
                  <span className="min-w-0 break-words text-zinc-200">{name}</span>
                  <span className="text-xs text-zinc-400">{license} · {trained ? "Used in training" : use}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/65 p-5">
            <h2 className="text-base font-semibold text-zinc-50">Testing with Deaf communities</h2>
            <ul className="mt-3 space-y-2 text-sm text-zinc-200">
              {["ADK", "Angie's Smile Foundation"].map((name) => (
                <li key={name} className="flex justify-between gap-3">
                  {name} <span className="rounded border border-amber-400/40 px-1.5 text-xs text-amber-300">Planned</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs leading-relaxed text-zinc-400">
              No sessions have taken place yet, and no fluent signer has reviewed the sign list.
            </p>
          </div>
        </section>

        <section aria-labelledby="pages">
          <h2 id="pages" className="text-xl font-semibold text-zinc-50">Pages</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {PAGES.map(({ href, title, icon: Icon, description }) => (
              <Link key={href} href={href} className="group rounded-xl border border-zinc-800 bg-zinc-900/60 p-5 transition-colors hover:border-cyan-400/50">
                <span className="flex items-center justify-between text-cyan-400">
                  <Icon className="h-5 w-5" /> <ArrowUpRight className="h-4 w-4 text-zinc-500" />
                </span>
                <h3 className="mt-3 text-base font-semibold text-zinc-100 group-hover:text-cyan-300">{title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">{description}</p>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
