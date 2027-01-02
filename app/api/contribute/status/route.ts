import type { ContributeStatus } from "@/lib/contribute/contract";
import { getPortal } from "@/lib/portal";
import { inviteCodes, portalConfig } from "@/lib/portal/config";
import { answer, cookie, guarded, SESSION_COOKIE } from "@/lib/portal/http";
import { contributionsOf, storageUse } from "@/lib/portal/service";

export const dynamic = "force-dynamic";

export const GET = (request: Request) =>
  guarded("contribute/status", async () => {
    const { mode } = portalConfig();
    const shut: ContributeStatus = { mode, open: false, inviteRequired: inviteCodes().length > 0, storage: "ok", contributor: null };
    if (mode === "off") return answer(shut);
    const portal = await getPortal();
    const [{ level }, contributor] = await Promise.all([storageUse(portal.db), contributionsOf(portal, cookie(request, SESSION_COOKIE))]);
    return answer({ ...shut, open: level !== "full", storage: level, contributor } satisfies ContributeStatus);
  });
