import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  serverExternalPackages: ["nodemailer"],
  experimental: {
    agentUpgrade: "security",
  } as any,
};

export default nextConfig;
