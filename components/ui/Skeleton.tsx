import type { ReactNode } from "react";

/** One grey bar. Decoration only: put it inside a SkeletonGroup, which speaks for it. */
export function Skeleton({ className = "h-4 w-full" }: { className?: string }) {
  return <span aria-hidden="true" className={`skeleton block ${className}`} />;
}

/** Announces once what is loading, and hides the bars from screen readers. */
export function SkeletonGroup({ label, className = "", children }: {
  /** What is loading, such as "the translator" */
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div role="status" className={className}>
      <span className="sr-only">Loading {label}…</span>
      {children}
    </div>
  );
}

/** Name and value rows, the same height as DataRows. */
export function SkeletonRows({ rows }: { rows: number }) {
  return (
    <div aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} className="flex min-h-8 items-center justify-between gap-6 border-t border-hair">
          <Skeleton className="h-3.5 w-2/5" />
          <Skeleton className="h-3.5 w-1/4" />
        </span>
      ))}
    </div>
  );
}
