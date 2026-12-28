import type { PublicFile } from "./api";
import type { RenderVault } from "./markdown";
import { parseLinktext } from "./vault/metadata";

/** What a note in a shared folder can lead to: the other files there. */
export interface PublicFolder {
  files: PublicFile[];
  /** Link target as written in the note → id of the file. */
  links: Record<string, string>;
  fileUrl: (id: string) => string;
}

/** Stands in for the vault on a public page: all it knows is what the server listed. */
export function publicVault(images: Record<string, string>, folder?: PublicFolder): RenderVault {
  const byPath = (path: string) => folder?.files.find((f) => f.path === path);
  return {
    readOnly: true,
    getFirstLinkpathDest: (linkpath) => {
      const { path } = parseLinktext(linkpath);
      if (Object.hasOwn(images, path)) return { path };
      return folder && Object.hasOwn(folder.links, path) ? folder.files.find((f) => f.id === folder.links[path]) : undefined;
    },
    cachedRead: () => undefined,
    fileUrl: (path) => images[path] ?? folder!.fileUrl(byPath(path)!.id),
    // A link to a picture that the note shows as well is known by the name it has there.
    linkTo: folder && ((path) => `#${byPath(path)?.id ?? folder.links[path] ?? ""}`),
  };
}
