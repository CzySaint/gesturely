import type { ExportItem } from "../portal/service";
import { download } from "../format";
import { exportLine } from "./clip";

type Ask = <T>(url: string, data?: unknown) => Promise<T>;

/**
 * Builds approved_export.jsonl in the browser. The points come straight from the private storage, so
 * the size is not limited by the server. People who withdrew are left out at the moment of each page.
 */
export async function exportDataset(language: "asl" | "ksl" | null, ask: Ask, onProgress: (done: number, total: number) => void) {
  const { id, clips: total } = await ask<{ id: string; clips: number }>("/api/review/exports", { language });
  const lines: string[] = [];
  const listed: Omit<ExportItem, "url">[] = [];
  for (let offset: number | null = 0; offset !== null; ) {
    const page: { items: ExportItem[]; next: number | null } = await ask(`/api/review/exports/${id}?offset=${offset}`);
    const made = await Promise.all(
      page.items.map(async ({ url, ...about }) => {
        const response = await fetch(url, { cache: "no-store" });
        if (!response.ok) throw new Error("The points of a clip could not be loaded, so nothing was exported. Try again.");
        return { about, line: `${exportLine(await response.json(), about)}\n` };
      })
    );
    for (const { about, line } of made) {
      listed.push(about);
      lines.push(line);
    }
    onProgress(lines.length, total);
    offset = page.next;
  }
  if (!lines.length) throw new Error("There is nothing left to export.");
  const signers = [...new Set(listed.map(({ signerHash }) => signerHash))];
  const manifest = {
    format: "gesturely-export-1", export: id, createdAt: new Date().toISOString(), language,
    clips: listed.length, signers: signers.map((signerHash) => ({ signer_hash: signerHash, clips: listed.filter((item) => item.signerHash === signerHash).length })),
    items: listed.map(({ id: clip, signerHash, language: signed, category, label, isFingerspelling, openDataset }) => ({
      clip, signer_hash: signerHash, language: signed, category, label, is_fingerspelling: isFingerspelling, open_dataset: openDataset,
    })),
    note: "Private. Only items with open_dataset true may ever be published, and only as points. Before each training run, check the review page for clips withdrawn since.",
  };
  download("approved_export.jsonl", lines, "application/x-ndjson");
  // Browsers drop the second of two downloads started at once.
  await new Promise((resolve) => setTimeout(resolve, 600));
  download("approved_export.manifest.json", [JSON.stringify(manifest, null, 2)]);
  return { clips: listed.length };
}
