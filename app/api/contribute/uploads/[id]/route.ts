import { getPortal } from "@/lib/portal";
import { answer, cookie, guarded, limit, sameSite, SESSION_COOKIE, uuid } from "@/lib/portal/http";
import { finishUpload } from "@/lib/portal/service";

/** Called once both files have been sent. */
export const POST = (request: Request, { params }: { params: Promise<{ id: string }> }) =>
  guarded("contribute/uploads/finish", async () => {
    limit(request, "contribute/uploads/finish", 60);
    sameSite(request);
    await finishUpload(await getPortal(), cookie(request, SESSION_COOKIE), uuid((await params).id));
    return answer({ received: true });
  });
