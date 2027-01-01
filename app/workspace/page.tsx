import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Workspace } from "@/components/Workspace";
import { parseExperiments } from "@/lib/experiments";

/** The training log is read when the site is built. */
export default function WorkspacePage() {
  const file = join(process.cwd(), "ml", "experiments.jsonl");
  return <Workspace experiments={existsSync(file) ? parseExperiments(readFileSync(file, "utf8")) : []} />;
}
