import { consentSchema } from "@/lib/contribute/contract";
import { getPortal } from "@/lib/portal";
import { inviteCodes } from "@/lib/portal/config";
import { answer, body, guarded, limit, sameSite, SESSION_COOKIE } from "@/lib/portal/http";
import { giveConsent, SESSION_DAYS } from "@/lib/portal/service";

export const POST = (request: Request) =>
  guarded("contribute/consent", async () => {
    limit(request, "contribute/consent", 10);
    const input = await body(request, consentSchema);
    const { session, withdrawalCode, termsVersion, termsSha256 } = await giveConsent(await getPortal(), input, inviteCodes());
    const response = answer({ withdrawalCode, termsVersion, termsSha256 }, 201);
    response.cookies.set(SESSION_COOKIE, session, {
      httpOnly: true, sameSite: "strict", secure: (request.headers.get("x-forwarded-proto") ?? new URL(request.url).protocol).startsWith("https"),
      path: "/api/contribute", maxAge: SESSION_DAYS * 24 * 3600,
    });
    return response;
  });

/** For a shared phone: the next person gives their own consent. Nothing that was sent is deleted. */
export const DELETE = (request: Request) =>
  guarded("contribute/consent", async () => {
    sameSite(request);
    const response = answer({ left: true });
    response.cookies.set(SESSION_COOKIE, "", { path: "/api/contribute", maxAge: 0 });
    return response;
  });
