import { reviewActionSchema } from "@/lib/contribute/contract";
import { requireReviewer } from "@/lib/portal";
import { answer, body, guarded, uuid } from "@/lib/portal/http";
import { decide, openSubmission } from "@/lib/portal/service";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };

export const GET = (request: Request, { params }: Context) =>
  guarded("review/clip", async () => {
    const { portal, reviewer } = await requireReviewer(request.headers);
    return answer(await openSubmission(portal, uuid((await params).id), reviewer.id));
  });

export const POST = (request: Request, { params }: Context) =>
  guarded("review/decide", async () => {
    const { portal, reviewer } = await requireReviewer(request.headers);
    const action = await body(request, reviewActionSchema);
    return answer({ item: await decide(portal, uuid((await params).id), action, reviewer.id) });
  });
