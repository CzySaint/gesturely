import { Atkinson_Hyperlegible_Mono, Atkinson_Hyperlegible_Next } from "next/font/google";

// Downloaded when the site is built and served from this site, so they also work offline.
const reading = Atkinson_Hyperlegible_Next({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-reading",
  fallback: ["ui-sans-serif", "system-ui", "sans-serif"],
});
const data = Atkinson_Hyperlegible_Mono({
  subsets: ["latin"],
  display: "swap",
  preload: false,
  variable: "--font-data",
  fallback: ["ui-monospace", "Menlo", "Consolas", "monospace"],
});

export const FONTS = `${reading.variable} ${data.variable}`;
