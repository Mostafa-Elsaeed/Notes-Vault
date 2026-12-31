import { useEffect, useRef, useState } from "react";
import { useScreen } from "@/lib/screen";
import type { Panel, Workspace } from "./WorkspaceContext";

/** Panels that open notes: as a drawer, they lie over the note that was opened. */
const FINDERS: Panel[] = ["files", "search", "tags"];

/** On small screens the sidebars become drawers over the note. */
export function useDrawers({ layout, setLayout, activeLeaf, goBack }: Pick<Workspace, "layout" | "setLayout" | "activeLeaf"> & { goBack: () => void }) {
  const screen = useScreen();
  const leftDrawer = screen === "phone";
  const rightDrawer = screen !== "desktop";
  const docked = useRef<{ leftOpen: boolean; rightOpen: boolean } | null>(null);
  useEffect(() => {
    // Drawers start closed. The docked state is put back when the screen grows again.
    if (screen !== "desktop") {
      setLayout((l) => {
        docked.current ??= { leftOpen: l.leftOpen, rightOpen: l.rightOpen };
        return { ...l, leftOpen: leftDrawer ? false : docked.current.leftOpen, rightOpen: false };
      });
    } else if (docked.current) {
      const restore = docked.current;
      docked.current = null;
      setLayout((l) => ({ ...l, ...restore }));
    }
  }, [screen, leftDrawer, setLayout]);
  // Opening a note closes the drawer it was found in, so that the note is visible.
  const leafKey = `${activeLeaf?.id}:${activeLeaf?.path}`;
  const [shownLeaf, setShownLeaf] = useState(leafKey);
  if (shownLeaf !== leafKey) {
    setShownLeaf(leafKey);
    const right = rightDrawer && layout.rightOpen && FINDERS.includes(layout.rightTab);
    if ((leftDrawer && layout.leftOpen) || right) setLayout((l) => ({ ...l, leftOpen: leftDrawer ? false : l.leftOpen, rightOpen: right ? false : l.rightOpen }));
  }
  const drawerOpen = (leftDrawer && layout.leftOpen) || (rightDrawer && layout.rightOpen);
  const closeDrawers = () =>
    setLayout((l) => ({ ...l, leftOpen: leftDrawer ? false : l.leftOpen, rightOpen: rightDrawer ? false : l.rightOpen }));

  // The back button of the Android app: closes what is open, or goes to the note before. If nothing is done, the app closes.
  useEffect(() => {
    const back = (e: Event) => {
      if (document.querySelector(".modal-container, .menu")) {
        (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      } else if (drawerOpen) closeDrawers();
      else if (activeLeaf.index > 0) goBack();
      else return;
      e.preventDefault();
    };
    window.addEventListener("notesvault:back", back);
    return () => window.removeEventListener("notesvault:back", back);
  });

  return { screen, leftDrawer, rightDrawer, drawerOpen, closeDrawers };
}
