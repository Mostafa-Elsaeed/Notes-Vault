import type { Layout, Workspace } from "./WorkspaceContext";

/** Pulls the edge of a sidebar with the mouse. */
export const sidebarResizer = (layout: Layout, setLayout: Workspace["setLayout"]) => (side: "left" | "right") => (e: React.MouseEvent) => {
  e.preventDefault();
  const startX = e.clientX;
  const start = side === "left" ? layout.leftWidth : layout.rightWidth;
  const move = (ev: MouseEvent) => {
    const delta = side === "left" ? ev.clientX - startX : startX - ev.clientX;
    const width = Math.max(180, Math.min(600, start + delta));
    setLayout((l) => (side === "left" ? { ...l, leftWidth: width } : { ...l, rightWidth: width }));
  };
  const up = () => {
    window.removeEventListener("mousemove", move);
    window.removeEventListener("mouseup", up);
    document.body.classList.remove("is-resizing");
  };
  document.body.classList.add("is-resizing");
  window.addEventListener("mousemove", move);
  window.addEventListener("mouseup", up);
};
