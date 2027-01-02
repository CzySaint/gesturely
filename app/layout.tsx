import type { Metadata, Viewport } from "next";
import "./globals.css";
import { FONTS } from "./fonts";
import { Footer } from "@/components/Credits";
import { OfflineBanner } from "@/components/OfflineBanner";
import { ServiceWorker } from "@/components/ServiceWorker";
import { TopNav } from "@/components/TopNav";

export const metadata: Metadata = {
  title: {
    default: "Gesturely: ASL to captions, on your own device",
    template: "%s | Gesturely",
  },
  description:
    "A prototype that reads American Sign Language in the browser and shows it as captions. Your camera picture stays on the device unless you choose to contribute clips. A Kenyan Sign Language pack is planned.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#dfe3e4",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={FONTS}>
      <body className="flex min-h-dvh flex-col bg-canvas text-ink">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:bg-ink focus:px-4 focus:py-3 focus:text-canvas">
          Skip to content
        </a>
        <ServiceWorker />
        <TopNav />
        <OfflineBanner />
        <div id="main" className="flex min-h-0 flex-1 flex-col">{children}</div>
        <Footer />
      </body>
    </html>
  );
}
