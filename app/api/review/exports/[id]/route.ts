import { requireReviewer } from "@/lib/portal";
import { answer, guarded, uuid } from "@/lib/portal/http";
import { exportPage, withdrawnFrom } from "@/lib/portal/service";

export const dynamic = "force-dynamic";

/** One page of an export, or with ?withdrawn=1 the clips that must be removed from its copies. */
export const GET = (request: Request, { params }: { params: Promise<{ id: string }> }) =>
  guarded("review/export", async () => {
    const { portal } = await requireReviewer(request.headers);
    const id = uuid((await params).id);
    const query = new URL(request.url).searchParams;
    if (query.get("withdrawn")) return answer({ removed: await withdrawnFrom(portal, id) });
    const offset = Math.max(0, Math.trunc(Number(query.get("offset"))) || 0);
    return answer(await exportPage(portal, id, offset));
  });
