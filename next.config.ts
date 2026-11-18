import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  serverExternalPackages: ["better-sqlite3"],
  experimental: {
    agentUpgrade: "latest",
  },
};

export default nextConfig;
