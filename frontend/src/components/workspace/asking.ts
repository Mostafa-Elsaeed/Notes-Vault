// Questions in a dialog, answered as a promise.

import type { DialogRequest } from "./ui";

export function askingWith(setDialog: (dialog: DialogRequest) => void) {
  const askText = (title: string, value?: string, message?: string) =>
    new Promise<string | null>((resolve) =>
      setDialog({ kind: "text", title, value, message, resolve: (v) => resolve(typeof v === "string" ? v.trim() : null) }),
    );

  const askConfirm = (title: string, message: string, confirmText = "Delete") =>
    new Promise<boolean>((resolve) =>
      setDialog({ kind: "confirm", title, message, confirmText, danger: true, resolve: (v) => resolve(v === true) }),
    );

  const askChoice = (title: string, value: string, options: { value: string; label: string }[], confirmText: string) =>
    new Promise<string | null>((resolve) =>
      setDialog({ kind: "choose", title, value, options, confirmText, resolve: (v) => resolve(typeof v === "string" ? v : null) }),
    );

  return { askText, askConfirm, askChoice };
}

export type Asking = ReturnType<typeof askingWith>;
