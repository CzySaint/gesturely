import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Other lockfiles in parent folders must not change what counts as the project.
  outputFileTracingRoot: import.meta.dirname,
  env: {
    // Names the offline cache, so every release starts with a fresh one. See public/sw.js.
    NEXT_PUBLIC_BUILD_ID: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) ?? Date.now().toString(36),
  },
};

export default nextConfig;
