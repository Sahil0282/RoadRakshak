import type { NextConfig } from "next";
import { BASE } from "./src/lib/base";

const nextConfig: NextConfig = {
  basePath: BASE,
  // Its own address opens the app too, not a 404.
  redirects: async () => [{ source: "/", destination: BASE, basePath: false, permanent: false }],
  reactCompiler: true,
  devIndicators: false,
};

export default nextConfig;
