import { createHash, timingSafeEqual } from "node:crypto";
import { getPortal } from "@/lib/portal";
import { answer, guarded } from "@/lib/portal/http";
import { clearStale, Refusal, runDeletions } from "@/lib/portal/service";

export const dynamic = "force-dynamic";

const digest = (text: string) => createHash("sha256").update(text).digest();

/** Once a day (vercel.json): finishes deletions that failed, and removes abandoned uploads. */
export const GET = (request: Request) =>
  guarded("portal-cleanup", async () => {
    const secret = process.env.CRON_SECRET;
    const given = request.headers.get("authorization") ?? "";
    if (!secret || !timingSafeEqual(digest(given), digest(`Bearer ${secret}`))) throw new Refusal(401, "Not allowed.");
    const portal = await getPortal();
    await clearStale(portal);
    return answer(await runDeletions(portal, 1000));
  });
