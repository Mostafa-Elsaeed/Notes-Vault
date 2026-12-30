import { pdfText } from "@/lib/pdf/text";
import { extension, isMarkdown } from "@/lib/vault/paths";
import type { VaultStore } from "@/lib/vault/VaultStore";
import { shareRoom } from "./material";

export const isPdf = (path: string) => extension(path) === "pdf";
export const canRead = (path: string) => isMarkdown(path) || isPdf(path);

/** The text of notes and PDFs for the AI, cut so that all of them fit. `unread` are those without any that could be read. */
export async function readFiles(vault: VaultStore, paths: string[], room: number) {
  const textOf = async (path: string) => (isMarkdown(path) ? vault.read(path) : isPdf(path) ? pdfText(await vault.readBytes(path), room) : "");
  // One with a password, or damaged, is only left out: the others are still of use.
  const found = await Promise.all(paths.map(async (path) => ({ path, text: await textOf(path).catch(() => "") })));
  const readable = found.filter((f) => f.text.trim());
  const texts = shareRoom(readable.map((f) => f.text), room);
  return { notes: readable.map(({ path }, i) => ({ path, text: texts[i] })), unread: found.filter((f) => !f.text.trim()).map((f) => f.path) };
}
