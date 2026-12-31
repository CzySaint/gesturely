"use client";

import type { TrackerMode } from "@/lib/useGestureTracker";

interface ToggleProps<T extends string> {
  label: string;
  value: T;
  options: { value: T; label: string; activeClass?: string }[];
  onChange: (next: T) => void;
}

export function Toggle<T extends string>({ label, value, options, onChange }: ToggleProps<T>) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex rounded-lg border border-zinc-800 bg-zinc-900/90 p-0.5"
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
            value === option.value
              ? (option.activeClass ?? "bg-cyan-400 text-zinc-950")
              : "text-zinc-400 hover:text-zinc-100"
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function ModeToggle({ mode, onChange }: { mode: TrackerMode; onChange: (next: TrackerMode) => void }) {
  return (
    <Toggle
      label="Operating mode"
      value={mode}
      onChange={onChange}
      options={[
        { value: "live", label: "Live" },
        { value: "demo", label: "Demo", activeClass: "bg-amber-400 text-zinc-950" },
      ]}
    />
  );
}
