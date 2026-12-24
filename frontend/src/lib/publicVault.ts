import type { RenderVault } from "./markdown";
import { parseLinktext } from "./vault/metadata";

/** Stands in for the vault on a shared note's public page: all it knows is the images the server listed. */
export function publicVault(images: Record<string, string>): RenderVault {
  return {
    readOnly: true,
    getFirstLinkpathDest: (linkpath) => {
      const { path } = parseLinktext(linkpath);
      return Object.hasOwn(images, path) ? { path } : undefined;
    },
    cachedRead: () => undefined,
    fileUrl: (path) => images[path],
  };
}
