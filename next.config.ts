import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // These packages use Node APIs and native-ish deps; keep them out of the bundle.
  serverExternalPackages: ["jsdom", "playwright-core"],
};

export default nextConfig;
