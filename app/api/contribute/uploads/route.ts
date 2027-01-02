import { uploadSchema } from "@/lib/contribute/contract";
import { getPortal } from "@/lib/portal";
import { answer, body, cookie, guarded, limit, SESSION_COOKIE } from "@/lib/portal/http";
import { startUpload } from "@/lib/portal/service";

export const POST = (request: Request) =>
  guarded("contribute/uploads", async () => {
    limit(request, "contribute/uploads", 40);
    const input = await body(request, uploadSchema);
    return answer(await startUpload(await getPortal(), cookie(request, SESSION_COOKIE), input));
  });
