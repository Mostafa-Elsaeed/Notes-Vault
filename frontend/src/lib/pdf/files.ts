// Names only: the vault needs them without everything else.

import { extension } from "@/lib/vault/paths";

export const INK_EXTENSION = "ink";
export const inkPath = (pdf: string) => `${pdf}.${INK_EXTENSION}`;
export const isInk = (path: string) => extension(path) === INK_EXTENSION;
/** The PDF that an ink file belongs to; null for any other file. */
export const inkedPdf = (path: string) => (/\.pdf\.ink$/i.test(path) ? path.slice(0, -INK_EXTENSION.length - 1) : null);
