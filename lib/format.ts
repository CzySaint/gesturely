/** Shown wherever there is no measurement. Never replace it with a guess. */
export const NONE = "—";

const unit = (value: number | null | undefined, name: string, digits = 0) =>
  value === null || value === undefined || !Number.isFinite(value) ? NONE : `${value.toFixed(digits)} ${name}`;

export const formatFps = (value: number | null) => unit(value, "FPS");
export const formatMs = (value: number | null) => unit(value, "ms", value !== null && value >= 100 ? 0 : 1);
export const percent = (value: number, digits = 0) => `${(value * 100).toFixed(digits)}%`;

export function formatBytes(bytes: number): string {
  if (bytes >= 1_000_000_000) return `${(bytes / 1_000_000_000).toFixed(1)} GB`;
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`;
  return bytes >= 1000 ? `${Math.round(bytes / 1000)} kB` : `${bytes} bytes`;
}

const divisor = (a: number, b: number): number => (b ? divisor(b, a % b) : a);

/** "16:9", or the nearest decimal ratio for sizes that do not reduce to small numbers. */
export function aspectLabel(width: number, height: number): string {
  if (!(width > 0 && height > 0)) return NONE;
  const common = divisor(width, height);
  const [w, h] = [width / common, height / common];
  return w <= 32 && h <= 32 ? `${w}:${h}` : `${(width / height).toFixed(2)}:1`;
}

export function download(name: string, content: BlobPart[], type = "application/json"): void {
  const url = URL.createObjectURL(new Blob(content, { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
