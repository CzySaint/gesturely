import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ServiceWorker } from "@/components/ServiceWorker";
import { TopNav } from "@/components/TopNav";

export const metadata: Metadata = {
  title: {
    default: "Gesturely — Eye-Level ASL Sign Translation",
    template: "%s | Gesturely",
  },
  description:
    "Software-first American Sign Language (ASL) translation prototype for eye-level communication between Deaf children, parents, and friends. A Kenyan Sign Language (KSL) pack is planned.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#09090b",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-dvh bg-zinc-950 text-zinc-50 selection:bg-cyan-400/25 selection:text-cyan-200">
        <ServiceWorker />
        <TopNav />
        <div className="min-h-[calc(100dvh-3.5rem)]">{children}</div>
      </body>
    </html>
  );
}
