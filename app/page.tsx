import Link from "next/link";
import {
  Activity,
  ArrowUpRight,
  Camera,
  Cpu,
  Database,
  Eye,
  Glasses,
  Hand,
  LayoutPanelLeft,
  QrCode,
  Radio,
  Sparkles,
} from "lucide-react";

const THREE_LAYERS = [
  {
    layer: "Layer 01",
    title: "Software Core",
    badge: "MediaPipe + 138-Float Vector",
    icon: Cpu,
    accent: "text-cyan-400 border-cyan-400/30 bg-cyan-400/10",
    description:
      "Browser-first 21-point hand tracking with wrist-origin & palm-length normalization, 10-frame stability gating, and WebSocket inference with automatic local Demo fallback.",
  },
  {
    layer: "Layer 02",
    title: "Parent AR Glasses",
    badge: "45° Optical Combiner HUD",
    icon: Glasses,
    accent: "text-emerald-400 border-emerald-400/30 bg-emerald-400/10",
    description:
      "Eye-level floating captions anchored directly above the child's signing hand so parents and friends never look down at a phone screen mid-conversation.",
  },
  {
    layer: "Layer 03",
    title: "Child Motion Glove + Fashion Wristband",
    badge: "12 BLE Telemetry Slots",
    icon: Radio,
    accent: "text-amber-400 border-amber-400/30 bg-amber-400/10",
    description:
      "Lightweight 5-finger flex sensors and wrist IMU orientation packed into 12 reserved vector slots to disambiguate occluded fingers and rapid KSL transitions.",
  },
];

const ROUTE_CARDS = [
  {
    href: "/live",
    title: "Mobile Rear-Camera Translator",
    subtitle: "/live",
    icon: Camera,
    tag: "Phone Ready",
    description:
      "One-tap 640×480 rear camera with Wake Lock, 21-point skeleton canvas, live word builder, speech output, and instant Demo toggle.",
  },
  {
    href: "/demo-hub",
    title: "Judge QR Station",
    subtitle: "/demo-hub",
    icon: QrCode,
    tag: "3-Step Demo",
    description:
      "Scannable QR code targeting /live?session=judge-demo, one-click link copy, and live transport status for judges.",
  },
  {
    href: "/simulate-glasses",
    title: "Glasses POV Simulator",
    subtitle: "/simulate-glasses",
    icon: Eye,
    tag: "AR HUD + 3D IMU",
    description:
      "Eyewear POV with hand-anchored translate3d HUD pill, Camera vs Glove Fusion panel, Three.js wrist orientation, and 45° optical mirror mode.",
  },
  {
    href: "/system-flow",
    title: "5-Node Live Pipeline X-Ray",
    subtitle: "/system-flow",
    icon: Activity,
    tag: "React Flow",
    description:
      "Interactive 5-stage pipeline tracing Capture, Normalization, Cloud ML & PostgreSQL, 10-Frame Stability Gate, and Dual Output.",
  },
  {
    href: "/record",
    title: "Alphabet Dataset Studio",
    subtitle: "/record",
    icon: Database,
    tag: "A–Z Capture",
    description:
      "Select A–Z, trigger a 3s Spacebar countdown, burst-capture 50 normalized frames, replay the skeleton, and export JSON.",
  },
  {
    href: "/workspace",
    title: "Split-Screen Telemetry Workbench",
    subtitle: "/workspace",
    icon: LayoutPanelLeft,
    tag: "63-Float Inspector",
    description:
      "Live webcam & FPS on the left; 63-float normalized vector matrix, Top-3 probability bars, word builder, and Speech-to-Sign reply on the right.",
  },
];

export default function HomePage() {
  return (
    <main className="bg-optical-grid relative overflow-hidden">
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-14">
        {/* Hero */}
        <section className="rounded-2xl border border-zinc-800/90 bg-zinc-950/85 p-6 backdrop-blur sm:p-10">
          <div className="flex flex-wrap items-center gap-2.5 text-xs font-medium text-cyan-300">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/35 bg-cyan-400/10 px-3 py-1">
              <Sparkles className="h-3.5 w-3.5" />
              Software-First KSL &amp; ASL Platform
            </span>
            <span className="rounded-full border border-zinc-800 bg-zinc-900 px-3 py-1 font-mono text-zinc-300">
              Zero Backend Required for Demo
            </span>
          </div>

          <div className="mt-6 grid gap-8 lg:grid-cols-[1.35fr_0.85fr] lg:items-center">
            <div>
              <h1 className="text-3xl font-bold tracking-tight text-zinc-50 sm:text-5xl sm:leading-[1.08]">
                Eye-level sign translation for Deaf children, parents, and friends.
              </h1>
              <p className="mt-4 max-w-2xl text-base leading-relaxed text-zinc-300 sm:text-lg">
                Gesturely turns any browser or mobile rear camera into a real-time Kenyan Sign
                Language (KSL) and ASL translation workbench—bridging spoken and signed
                conversation without forcing eyes down to a screen.
              </p>

              <div className="mt-7 flex flex-wrap gap-3">
                <Link
                  href="/live"
                  className="inline-flex items-center gap-2 rounded-xl bg-cyan-400 px-5 py-3 text-sm font-semibold text-zinc-950 transition-colors hover:bg-cyan-300"
                >
                  <Camera className="h-4 w-4" />
                  Launch Live Translator
                </Link>
                <Link
                  href="/simulate-glasses"
                  className="inline-flex items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-5 py-3 text-sm font-semibold text-zinc-100 transition-colors hover:border-cyan-400/50 hover:text-cyan-300"
                >
                  <Glasses className="h-4 w-4" />
                  Open Glasses POV
                </Link>
                <Link
                  href="/demo-hub"
                  className="inline-flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 px-5 py-3 text-sm font-medium text-zinc-300 transition-colors hover:border-zinc-700 hover:text-zinc-50"
                >
                  <QrCode className="h-4 w-4" />
                  Judge QR Hub
                </Link>
              </div>
            </div>

            {/* Compact Telemetry Preview Card */}
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/75 p-5">
              <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
                <div className="flex items-center gap-2">
                  <Hand className="h-4 w-4 text-cyan-400" />
                  <span className="text-sm font-semibold text-zinc-100">
                    Unified 138-Float Packet
                  </span>
                </div>
                <span className="rounded bg-emerald-400/15 px-2 py-0.5 font-mono text-[11px] text-emerald-300">
                  10-Frame Gate
                </span>
              </div>

              <dl className="mt-4 grid grid-cols-2 gap-3 font-mono text-xs">
                <div className="rounded-lg border border-zinc-800/80 bg-zinc-950 p-3">
                  <dt className="text-zinc-400">Hand Landmarks</dt>
                  <dd className="mt-1 text-lg font-bold text-cyan-300">63 × 2</dd>
                  <dd className="text-[11px] text-zinc-500">Wrist-centered / palm norm</dd>
                </div>
                <div className="rounded-lg border border-zinc-800/80 bg-zinc-950 p-3">
                  <dt className="text-zinc-400">Glove Slots</dt>
                  <dd className="mt-1 text-lg font-bold text-amber-300">+12 BLE</dd>
                  <dd className="text-[11px] text-zinc-500">5 flex + wrist IMU</dd>
                </div>
                <div className="rounded-lg border border-zinc-800/80 bg-zinc-950 p-3">
                  <dt className="text-zinc-400">Capture Target</dt>
                  <dd className="mt-1 text-lg font-bold text-zinc-100">30 FPS</dd>
                  <dd className="text-[11px] text-zinc-500">640×480 rear camera</dd>
                </div>
                <div className="rounded-lg border border-zinc-800/80 bg-zinc-950 p-3">
                  <dt className="text-zinc-400">Fallback Mode</dt>
                  <dd className="mt-1 text-lg font-bold text-emerald-300">Auto Demo</dd>
                  <dd className="text-[11px] text-zinc-500">Works without WS/cam</dd>
                </div>
              </dl>
            </div>
          </div>
        </section>

        {/* 3-Layer Architecture Summary */}
        <section className="mt-10" aria-labelledby="three-layer-heading">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 id="three-layer-heading" className="text-xl font-semibold text-zinc-50">
                Three-Layer System Architecture
              </h2>
              <p className="mt-1 text-sm text-zinc-400">
                Built software-first today, designed for seamless optical eyewear and wearable sensor fusion.
              </p>
            </div>
            <Link
              href="/system-flow"
              className="inline-flex items-center gap-1 text-xs font-medium text-cyan-400 hover:text-cyan-300"
            >
              Inspect live 5-node pipeline
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-3">
            {THREE_LAYERS.map((item) => {
              const Icon = item.icon;
              return (
                <article
                  key={item.layer}
                  className="flex flex-col justify-between rounded-xl border border-zinc-800 bg-zinc-900/65 p-5"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs text-zinc-400">{item.layer}</span>
                      <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] ${item.accent}`}>
                        <Icon className="h-3 w-3" />
                        {item.badge}
                      </span>
                    </div>
                    <h3 className="mt-3 text-lg font-semibold text-zinc-50">{item.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-zinc-300">
                      {item.description}
                    </p>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* All Routes Grid */}
        <section className="mt-10" aria-labelledby="routes-heading">
          <h2 id="routes-heading" className="text-xl font-semibold text-zinc-50">
            Platform Routes &amp; Interactive Tools
          </h2>
          <p className="mt-1 text-sm text-zinc-400">
            Every route operates immediately in local Demo Simulation Mode or connects live via webcam and WebSocket.
          </p>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {ROUTE_CARDS.map((card) => {
              const Icon = card.icon;
              return (
                <Link
                  key={card.href}
                  href={card.href}
                  className="group flex flex-col justify-between rounded-xl border border-zinc-800 bg-zinc-900/60 p-5 transition-colors hover:border-cyan-400/50 hover:bg-zinc-900"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-cyan-400 group-hover:border-cyan-400/40">
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] text-zinc-400">
                        {card.tag}
                      </span>
                    </div>

                    <div className="mt-4 flex items-baseline justify-between gap-2">
                      <h3 className="text-base font-semibold text-zinc-100 group-hover:text-cyan-300">
                        {card.title}
                      </h3>
                    </div>
                    <p className="mt-0.5 font-mono text-xs text-cyan-400/80">{card.subtitle}</p>
                    <p className="mt-2.5 text-sm leading-relaxed text-zinc-400">
                      {card.description}
                    </p>
                  </div>

                  <div className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-zinc-300 group-hover:text-cyan-300">
                    Open route
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      </div>
    </main>
  );
}
