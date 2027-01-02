import { reviewFilterSchema } from "@/lib/contribute/contract";
import { requireReviewer } from "@/lib/portal";
import { answer, guarded } from "@/lib/portal/http";
import { listSubmissions, Refusal } from "@/lib/portal/service";

export const dynamic = "force-dynamic";

export const GET = (request: Request) =>
  guarded("review/clips", async () => {
    const { portal } = await requireReviewer(request.headers);
    const filter = reviewFilterSchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!filter.success) throw new Refusal(400, "That filter is not valid.");
    return answer(await listSubmissions(portal, filter.data));
  });
