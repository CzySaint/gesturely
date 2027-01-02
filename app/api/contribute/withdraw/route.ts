import { z } from "zod";
import { getPortal } from "@/lib/portal";
import { answer, body, cookie, guarded, limit, SESSION_COOKIE } from "@/lib/portal/http";
import { withdraw } from "@/lib/portal/service";

/** With the code from the receipt, or from the browser that contributed */
const schema = z.union([z.object({ code: z.string().min(10).max(80) }).strict(), z.object({ thisBrowser: z.literal(true) }).strict()]);

export const POST = (request: Request) =>
  guarded("contribute/withdraw", async () => {
    limit(request, "contribute/withdraw", 10);
    const input = await body(request, schema);
    const by = "code" in input ? { code: input.code } : { session: cookie(request, SESSION_COOKIE) };
    const response = answer(await withdraw(await getPortal(), by));
    response.cookies.set(SESSION_COOKIE, "", { path: "/api/contribute", maxAge: 0 });
    return response;
  });
