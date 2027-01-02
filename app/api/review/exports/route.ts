import { z } from "zod";
import { LANGUAGES } from "@/lib/contribute/contract";
import { requireReviewer } from "@/lib/portal";
import { answer, body, guarded } from "@/lib/portal/http";
import { startExport } from "@/lib/portal/service";

const schema = z.object({ language: z.enum(LANGUAGES).nullable() }).strict();

export const POST = (request: Request) =>
  guarded("review/export", async () => {
    const { portal, reviewer } = await requireReviewer(request.headers);
    const { language } = await body(request, schema);
    return answer(await startExport(portal, language, reviewer.id), 201);
  });
