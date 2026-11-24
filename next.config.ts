import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  output: "standalone",
  serverExternalPackages: ["better-sqlite3"],
  experimental: {
    agentUpgrade: "latest",
  },
};

export default nextConfig;
