import type { MetadataRoute } from "next";

/** Made once, by the build. */
export const dynamic = "force-static";

/** For "Add to home screen" */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Quanta",
    short_name: "Quanta",
    description: "The networked note architecture",
    start_url: "/",
    display: "standalone",
    background_color: "#10131b",
    theme_color: "#10131b",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
