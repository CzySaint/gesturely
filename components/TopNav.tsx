"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Menu, X } from "lucide-react";
import { PAGE } from "./ui/Layout";

const ITEMS = [
  { href: "/", label: "Overview" },
  { href: "/live", label: "Live" },
  { href: "/record", label: "Record" },
  { href: "/contribute", label: "Contribute" },
  { href: "/demo-hub", label: "Demo" },
  { href: "/simulate-glasses", label: "Glasses" },
  { href: "/system-flow", label: "Pipeline" },
  { href: "/workspace", label: "Workspace" },
];

/** Frame lines above a caption: what the app does, in one mark. */
export function Mark({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden className={className}>
      <rect width="64" height="64" rx="10" fill="#000" />
      <path d="M14 24V14h10M40 14h10v10" fill="none" stroke="#fff" strokeWidth="4" />
      <rect x="14" y="38" width="36" height="12" rx="2" fill="#ffd60a" />
    </svg>
  );
}

export function TopNav() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement | null>(null);
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      toggle.current?.focus();
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);

  return (
    <header className="sticky top-0 z-40 border-b-[1.5px] border-ink bg-canvas pt-[env(safe-area-inset-top)]">
      <div className={`${PAGE} flex h-[calc(var(--header)-1.5px)] items-center justify-between gap-6`}>
        <Link href="/" className="flex items-center gap-2.5 text-lg font-bold tracking-tight">
          <Mark /> Gesturely
        </Link>
        <nav aria-label="Pages" className="hidden h-full lg:block">
          <ul className="flex h-full">
            {ITEMS.map(({ href, label }) => {
              const active = pathname === href;
              return (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={active ? "page" : undefined}
                    className={`flex h-full items-center border-b-[5px] px-3.5 pt-[5px] transition-colors ${
                      active ? "border-ink font-bold" : "border-transparent text-soft hover:text-ink"
                    }`}
                  >
                    {label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <button
          ref={toggle}
          type="button"
          className="key min-h-10 lg:hidden"
          aria-expanded={open}
          aria-controls="page-menu"
          onClick={() => setOpen((shown) => !shown)}
        >
          {open ? <X aria-hidden /> : <Menu aria-hidden />} Menu
        </button>
      </div>
      {open && (
        <nav id="page-menu" aria-label="Pages" className="absolute inset-x-0 top-full border-b-[1.5px] border-ink bg-canvas lg:hidden">
          <ul className={`${PAGE} grid grid-cols-2 gap-x-6 py-2 sm:grid-cols-4`}>
            {ITEMS.map(({ href, label }) => (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={pathname === href ? "page" : undefined}
                  className={`flex min-h-12 items-center border-b border-hair text-lg ${pathname === href ? "font-bold underline decoration-[3px] underline-offset-4" : ""}`}
                >
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </header>
  );
}
