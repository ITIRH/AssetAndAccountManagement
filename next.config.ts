import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  serverExternalPackages: ["mammoth", "unpdf", "playwright-core"],
  allowedDevOrigins: [
    "10.20.103.37",
    "10.20.100.209",
    "10.20.97.251",
    "10.20.*.*",
    "desktop-sp6jbu3",
    "127.0.0.1",
  ],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
