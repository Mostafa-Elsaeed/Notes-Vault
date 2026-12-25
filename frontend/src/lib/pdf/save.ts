import { ApiError } from "@/lib/api";
import type { VaultStore } from "@/lib/vault/VaultStore";
import { inkedPdf } from "./files";
import { mergeInk, parseInk, writeInk } from "./ink";

/** Saves what is written on a PDF. When another device was faster, the lines of both are kept. */
export async function saveInk(vault: VaultStore, path: string, content: string) {
  for (let attempt = 0; ; attempt++) {
    const pdf = inkedPdf(path);
    // Deleted in the meantime: nothing to write on.
    if (pdf && !vault.exists(pdf)) return;
    try {
      return vault.exists(path) ? await vault.modify(path, content) : await vault.create(path, content, { fresh: true });
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 409) || attempt >= 3) throw error;
      const base = parseInk(vault.cachedRead(path) ?? "");
      const theirs = parseInk(await vault.refresh(path));
      content = writeInk(mergeInk(base, parseInk(content), theirs));
    }
  }
}
