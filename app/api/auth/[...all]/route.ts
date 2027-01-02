import { getPortal, onThisComputer } from "@/lib/portal";
import { guarded } from "@/lib/portal/http";
import { Refusal } from "@/lib/portal/service";

const handle = (request: Request) =>
  guarded("auth", async () => {
    const { auth, mode } = await getPortal();
    if (mode === "local" && !onThisComputer(request.headers)) throw new Refusal(403, "Sign in on this computer, at http://localhost.");
    return auth.handle(request);
  });
export { handle as GET, handle as POST };
