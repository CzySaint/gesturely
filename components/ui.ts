const BUTTON =
  "inline-flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 [&>svg]:shrink-0";

export const PRIMARY = `${BUTTON} bg-cyan-400 text-zinc-950 hover:bg-cyan-300`;
export const SECONDARY = `${BUTTON} border border-zinc-700 bg-zinc-950/90 text-zinc-200 hover:border-cyan-400/50 hover:text-cyan-300`;
export const DANGER = `${BUTTON} border border-zinc-700 bg-zinc-950/90 text-zinc-300 hover:border-rose-400/50 hover:text-rose-200`;
export const CARD = "rounded-2xl border border-zinc-800 bg-zinc-900/75 p-4";
export const FIELD =
  "w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-cyan-400/60 focus:outline-none";

export const megabytes = (bytes: number) => `${(bytes / 1_000_000).toFixed(1)} MB`;

export function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
