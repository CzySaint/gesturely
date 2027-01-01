import type { ReactNode } from "react";

// Pages and their loading screens share these, so both have the same shape.
export const PAGE = "mx-auto w-full max-w-[88rem] px-4 sm:px-6 lg:px-8";

export function PageHeader({ title, intro, children }: { title: ReactNode; intro: ReactNode; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4 py-6 lg:py-8">
      <div className="min-w-0 max-w-2xl">
        <h1>{title}</h1>
        <p className="mt-2 text-soft">{intro}</p>
      </div>
      {children && <div className="flex flex-wrap items-end gap-x-4 gap-y-3">{children}</div>}
    </header>
  );
}

/** A titled part of a page. Separated by a rule and space, not by a box. */
export function Section({ id, title, aside, className = "", children }: {
  id?: string;
  title: string;
  aside?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} id={id} className={`min-w-0 border-t-[1.5px] border-ink pt-3 ${className}`}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2>{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

export type Row = [name: string, value: ReactNode];

/** Measured values: plain name, monospace value. */
export function DataRows({ rows }: { rows: Row[] }) {
  return (
    <dl>
      {rows.map(([name, value]) => (
        <div key={name} className="flex min-h-8 items-baseline justify-between gap-4 border-t border-hair py-1.5 text-sm">
          <dt className="shrink-0 text-soft">{name}</dt>
          <dd className="min-w-0 text-right font-mono text-xs [overflow-wrap:anywhere]">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
