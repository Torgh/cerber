import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // PDF rendering and image resizing use native modules, and nodemailer is plain Node code; keep them out of the bundle.
  serverExternalPackages: ["sharp", "@napi-rs/canvas", "unpdf", "nodemailer"],
  experimental: { serverActions: { bodySizeLimit: "50mb" } },
};

export default nextConfig;
