/** Must run before Excalidraw loads, or its fonts come from a public server. */
export function serveFonts() {
  (window as { EXCALIDRAW_ASSET_PATH?: string }).EXCALIDRAW_ASSET_PATH = "/excalidraw/";
}
