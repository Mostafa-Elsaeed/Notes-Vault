import type { NextConfig } from "next";

// The browser only ever talks to the Next.js origin; /api is proxied to the ASP.NET Core backend.
// Same origin keeps the auth cookie first-party (SameSite=Strict) and needs no CORS.
// Rewrites are fixed at build time; in the Docker image the API listens on 127.0.0.1:5213 inside the container.
const backendUrl = process.env.BACKEND_URL ?? "http://localhost:5213";

const nextConfig: NextConfig = {
  // Self-contained server.js + minimal node_modules, used by the Docker image.
  output: "standalone",
  cacheComponents: true,
  partialPrefetching: true,
  // Next.js cuts off larger requests, also those it only passes on. A little more than the API's own limit for a file (50 MB).
  experimental: { proxyClientMaxBodySize: "51mb" },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${backendUrl}/api/:path*` }];
  },
};

export default nextConfig;
