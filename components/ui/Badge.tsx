import type { ReactNode } from "react";
import { Ban, Camera, CameraOff, Check, CircleDashed, CirclePlus, Clock, FlaskConical, LoaderCircle, TriangleAlert, WifiOff, type LucideIcon } from "lucide-react";

const TONES = {
  ready: "text-ready",
  caution: "text-caution",
  error: "text-error",
  guard: "text-guard",
  off: "text-soft",
} as const;
export type Tone = keyof typeof TONES;

const ICONS = {
  live: Camera,
  off: CameraOff,
  ok: Check,
  untrained: CircleDashed,
  planned: Clock,
  optional: CirclePlus,
  simulated: FlaskConical,
  busy: LoaderCircle,
  warning: TriangleAlert,
  offline: WifiOff,
  blocked: Ban,
} satisfies Record<string, LucideIcon>;

/** A status: always an icon and words, never a color alone. */
export function Badge({ tone, icon, children, live = false, solid = false }: {
  tone: Tone;
  icon: keyof typeof ICONS;
  children: ReactNode;
  /** Announce changes to screen readers */
  live?: boolean;
  /** Opaque background, for use on top of video */
  solid?: boolean;
}) {
  const Icon = ICONS[icon];
  return (
    <span
      role={live ? "status" : undefined}
      className={`inline-flex max-w-full items-center gap-1.5 text-sm font-semibold ${TONES[tone]} ${solid ? "rounded-[4px] bg-canvas px-2 py-1" : ""}`}
    >
      <Icon aria-hidden className="h-4 w-4 shrink-0" />
      <span className="min-w-0">{children}</span>
    </span>
  );
}
