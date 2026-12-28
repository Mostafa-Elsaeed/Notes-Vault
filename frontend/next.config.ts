import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

// The browser only ever talks to one address, for the app and for /api. Same origin keeps the auth cookie first-party
// (SameSite=Strict) and needs no CORS.

/** For the Docker image: plain files, which the ASP.NET Core server sends itself. There is no Node.js in the image. */
const files: NextConfig = { output: "export" };

/** `npm run dev`: this server passes on what the API does, and the addresses that WebApp.cs knows in the image. */
const development: NextConfig = {
  experimental: {
    // Next.js cuts off larger requests, also those it only passes on. Linked servers send a file of the API's limit (50 MB)
    // as base64 text, which is a third larger.
    proxyClientMaxBodySize: "70mb",
    // It gives up on the API after 30 seconds otherwise.
    proxyTimeout: 300_000,
  },
  async rewrites() {
    return [
      { source: "/api/:path*", destination: `${process.env.BACKEND_URL ?? "http://localhost:5213"}/api/:path*` },
      { source: "/s/:token", destination: "/s" },
    ];
  },
};

export default function config(phase: string): NextConfig {
  return phase === PHASE_DEVELOPMENT_SERVER ? development : files;
}
