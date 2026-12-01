import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // Photos are already compressed client-side and served by /api/images.
  images: { unoptimized: true },
};

export default nextConfig;
