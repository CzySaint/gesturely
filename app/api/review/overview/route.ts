import { requireReviewer } from "@/lib/portal";
import { answer, guarded } from "@/lib/portal/http";
import { reviewOverview } from "@/lib/portal/service";

export const dynamic = "force-dynamic";

export const GET = (request: Request) =>
  guarded("review/overview", async () => {
    const { portal } = await requireReviewer(request.headers);
    return answer(await reviewOverview(portal));
  });
