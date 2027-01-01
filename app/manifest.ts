import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Gesturely",
    short_name: "Gesturely",
    description: "ASL-first sign translation prototype",
    start_url: "/live",
    display: "standalone",
    background_color: "#dfe3e4",
    theme_color: "#dfe3e4",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
