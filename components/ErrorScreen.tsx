import type { ReactNode } from "react";
import Link from "next/link";
import { PAGE } from "./ui/Layout";

/** Full-page message. Says what happened, what is safe, and what to do next. */
export function ErrorScreen({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <main className={`${PAGE} flex flex-1 flex-col justify-center py-16`}>
      <div className="max-w-2xl border-l-[6px] border-ink pl-6">
        <h1>{title}</h1>
        <div className="mt-3 space-y-2 text-lg text-soft">{children}</div>
        <div className="mt-6 flex flex-wrap gap-3">
          {action}
          <Link href="/live" className="key">Open Live</Link>
          <Link href="/" className="key">Overview</Link>
        </div>
      </div>
    </main>
  );
}
