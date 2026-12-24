// The whiteboard's fonts are served by this app. Without them Excalidraw would load them from a public server.
import { cpSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

const from = fileURLToPath(new URL("../node_modules/@excalidraw/excalidraw/dist/prod/fonts", import.meta.url));
const to = fileURLToPath(new URL("../public/excalidraw/fonts", import.meta.url));
rmSync(to, { recursive: true, force: true });
cpSync(from, to, { recursive: true });
