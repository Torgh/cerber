import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // PDF rendering and image resizing use native modules, and nodemailer is plain Node code; keep them out of the bundle.
  serverExternalPackages: ["sharp", "@napi-rs/canvas", "unpdf", "nodemailer"],
  // proxy.ts reads the body first and by default passes on only its first 10 MB: a longer scan would arrive cut off.
  experimental: { serverActions: { bodySizeLimit: "50mb" }, proxyClientMaxBodySize: "4gb" },
};

export default nextConfig;
