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
  experimental: {
    // Next.js cuts off larger requests, also those it only passes on. Linked servers send a file of the API's limit (50 MB)
    // as base64 text, which is a third larger.
    proxyClientMaxBodySize: "70mb",
    // It gives up on the API after 30 seconds otherwise: too short for a slow machine that takes in many notes at once.
    proxyTimeout: 300_000,
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${backendUrl}/api/:path*` }];
  },
};

export default nextConfig;
