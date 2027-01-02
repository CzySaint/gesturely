import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Footer } from "@/components/Credits";
import { termsText } from "@/lib/contribute/terms";

const page = vi.hoisted(() => ({ path: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => page.path }));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("credits", () => {
  it("name the team, the event and the address on every page but Live", () => {
    const html = renderToStaticMarkup(createElement(Footer));
    expect(html).toContain("Alexander, Cia, Glen and Millicent");
    expect(html).toContain("CMI Hackathon");
    expect(html).toContain("mailto:alexanderwilliam6970@gmail.com");
    page.path = "/live";
    expect(renderToStaticMarkup(createElement(Footer))).toBe("");
  });
  it("are in the notice, which still says that no lawyer has read it", () => {
    for (const part of ["Alexander, Cia, Glen and Millicent", "CMI Hackathon", "alexanderwilliam6970@gmail.com", "Not reviewed by a lawyer"]) expect(termsText()).toContain(part);
  });
  it("use another address when one is set", async () => {
    vi.stubEnv("NEXT_PUBLIC_CONTRIBUTE_EMAIL", "team@example.org");
    vi.resetModules();
    expect((await import("@/lib/team")).ENQUIRIES).toBe("team@example.org");
  });
});
