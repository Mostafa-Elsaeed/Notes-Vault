// Files of libraries that the browser loads by address, served by this app instead of a public server.
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));

const fonts = path("../public/excalidraw/fonts");
rmSync(fonts, { recursive: true, force: true });
cpSync(path("../node_modules/@excalidraw/excalidraw/dist/prod/fonts"), fonts, { recursive: true });

const pdf = path("../public/pdfjs");
rmSync(pdf, { recursive: true, force: true });
mkdirSync(pdf, { recursive: true });
for (const folder of ["cmaps", "standard_fonts", "wasm", "iccs"]) cpSync(path(`../node_modules/pdfjs-dist/${folder}`), `${pdf}/${folder}`, { recursive: true });
cpSync(path("../node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs"), `${pdf}/pdf.worker.min.mjs`);
