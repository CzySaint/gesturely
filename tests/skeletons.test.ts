import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import * as screens from "@/components/skeletons";
import { CaptionBand, type CaptionState } from "@/components/Caption";
import { DownloadBar } from "@/components/Status";

const pages = Object.entries(screens) as [string, ComponentType][];
const text = (html: string) => html.replace(/<[^>]+>/g, " ");

describe("loading screens", () => {
  it("exist for all ten pages", () => {
    expect(pages.filter(([name]) => /Skeleton$/.test(name) && name !== "InspectorSkeleton")).toHaveLength(10);
  });

  it.each(pages)("%s is announced once and hides its bars", (_, Screen) => {
    const html = renderToStaticMarkup(createElement(Screen));
    expect(html.match(/role="status"/g)).toHaveLength(1);
    expect(html).toMatch(/class="sr-only">Loading [^<]+…</);
    const bars = html.match(/<[^>]*class="skeleton[^>]*>/g) ?? [];
    expect(bars.length).toBeGreaterThan(3);
    expect(bars.every((bar) => bar.includes('aria-hidden="true"'))).toBe(true);
  });

  it.each(pages)("%s shows no numbers", (_, Screen) => {
    expect(text(renderToStaticMarkup(createElement(Screen)))).not.toMatch(/\d/);
  });
});

describe("download progress", () => {
  const show = (loaded: number, total: number) => renderToStaticMarkup(createElement(DownloadBar, { loaded, total }));
  it("shows a share only when the size is known", () => {
    expect(show(5_000_000, 10_000_000)).toContain("5.0 MB of 10.0 MB (50%)");
    expect(show(5_000_000, 0)).toContain("5.0 MB so far");
    expect(show(5_000_000, 0)).not.toContain("%)");
  });
});

describe("caption while the online model is asked", () => {
  const show = (state: Partial<CaptionState>) =>
    renderToStaticMarkup(createElement(CaptionBand, { caption: { text: "MOTHER HOME", sentence: "MOTHER HOME", polished: null, waitedS: null, count: 2, demo: false, ...state } as CaptionState }));
  it("keeps the words on screen and counts down to the word list", () => {
    const html = show({ waitedS: 4 });
    expect(text(html)).toContain("MOTHER HOME");
    expect(text(html)).toContain("Word list in 11 s");
    expect(html).toContain("skeleton");
    expect(show({})).not.toContain("skeleton");
  });

  it("says when it fell back, and why", () => {
    const html = show({ polished: { source: "offline-fallback", reason: "Too many requests, wait a minute", sentence: "MOTHER HOME" } as never });
    expect(text(html)).toContain("Too many requests, wait a minute. Showing the plain word list.");
    expect(html).not.toContain("Gemini, free tier");
  });
});
