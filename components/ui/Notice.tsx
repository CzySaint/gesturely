import type { ReactNode } from "react";
import { CircleDashed, ShieldCheck, TriangleAlert } from "lucide-react";

const KINDS = {
  caution: { icon: CircleDashed, tone: "text-caution" },
  error: { icon: TriangleAlert, tone: "text-error" },
  guard: { icon: ShieldCheck, tone: "text-guard" },
} as const;

/** Something the reader should know or do. `error` interrupts screen readers; the others do not. */
export function Notice({ kind, title, children, action }: {
  kind: keyof typeof KINDS;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  const { icon: Icon, tone } = KINDS[kind];
  return (
    <div role={kind === "error" ? "alert" : undefined} className="flex gap-3 border-y border-hair bg-panel px-4 py-3">
      <Icon aria-hidden className={`mt-0.5 h-5 w-5 shrink-0 ${tone}`} />
      <div className="min-w-0 flex-1 text-sm leading-relaxed">
        <p className={`text-base font-bold ${tone}`}>{title}</p>
        {children && <div className="mt-0.5">{children}</div>}
        {action && <div className="mt-2.5 flex flex-wrap gap-2">{action}</div>}
      </div>
    </div>
  );
}
