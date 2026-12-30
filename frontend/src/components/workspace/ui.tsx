"use client";

// Small building blocks shared by the workspace, named after their Obsidian counterparts:
// Menu (context menus), Notice (toasts) and Modal.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Popup, type PopupItem } from "@/components/ui/Popup";
import { Select } from "@/components/ui/Select";

// ---------- Menu ----------

export interface MenuItem extends PopupItem {
  onClick?: () => void;
}

export interface MenuState {
  x: number;
  y: number;
  items: MenuItem[];
  title?: string;
}

export function Menu({ menu, onClose }: { menu: MenuState; onClose: () => void }) {
  const pick = (i: number) => {
    onClose();
    menu.items[i].onClick?.();
  };
  return <Popup kind="menu" at={menu} items={menu.items} title={menu.title} onPick={pick} onClose={onClose} />;
}

// ---------- Notice ----------

export interface NoticeItem {
  id: number;
  message: string;
  action?: NoticeAction;
}
/** A button in the message. */
export interface NoticeAction {
  label: string;
  run: () => void;
}

export function Notices({ notices, dismiss }: { notices: NoticeItem[]; dismiss: (id: number) => void }) {
  return (
    <div className="notice-container">
      {notices.map((n) => (
        <div key={n.id} className="notice" onClick={() => dismiss(n.id)}>
          {n.message}
          {n.action && (
            <button className="mod-link" onClick={n.action.run}>
              {n.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

// ---------- Modal ----------

export function Modal({
  title,
  children,
  onClose,
  className,
}: {
  title?: string;
  children: ReactNode;
  onClose: () => void;
  className?: string;
}) {
  useEffect(() => {
    // With a menu open, a card in the hand, or keys or an icon being chosen, Escape is for that. It is asked first (capture), while they are still there.
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !document.querySelector(".menu, .is-recording, .icon-tiles .folder-icon-picker, body.is-dragging-card") && onClose();
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [onClose]);

  return (
    <div className="modal-container">
      <div className="modal-bg" onMouseDown={onClose} />
      <div className={`modal ${className ?? ""}`} role="dialog" aria-modal="true">
        <div className="modal-close-button" onClick={onClose} aria-label="Close">
          ×
        </div>
        {title && <div className="modal-title">{title}</div>}
        <div className="modal-content">{children}</div>
      </div>
    </div>
  );
}

export interface DialogRequest {
  kind: "text" | "confirm" | "choose";
  /** For "choose". */
  options?: { value: string; label: string }[];
  title: string;
  message?: string;
  value?: string;
  confirmText?: string;
  danger?: boolean;
  resolve: (value: string | boolean | null) => void;
}

export function Dialog({ request, onDone }: { request: DialogRequest; onDone: () => void }) {
  const [value, setValue] = useState(request.value ?? "");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.focus();
    // Select the name without its extension, like Obsidian's rename.
    const dot = el.value.lastIndexOf(".");
    el.setSelectionRange(0, dot > 0 ? dot : el.value.length);
  }, []);

  const finish = (result: string | boolean | null) => {
    request.resolve(result);
    onDone();
  };

  return (
    <Modal title={request.title} onClose={() => finish(null)}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          finish(request.kind === "confirm" ? true : value);
        }}
      >
        {request.message && <p className="modal-message">{request.message}</p>}
        {request.kind === "text" && (
          <input ref={input} className="modal-input" value={value} onChange={(e) => setValue(e.target.value)} />
        )}
        {request.kind === "choose" && (
          <Select className="modal-input" autoFocus aria-label={request.title} value={value} options={request.options ?? []} onChange={setValue} />
        )}
        <div className="modal-button-container">
          <button type="submit" className={request.danger ? "mod-warning" : "mod-cta"} autoFocus={request.kind === "confirm"}>
            {request.confirmText ?? "OK"}
          </button>
          <button type="button" onClick={() => finish(null)}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ---------- Settings rows ----------

export function Setting({ name, description, children }: { name: string; description?: string; children: React.ReactNode }) {
  return (
    <div className="setting-item">
      <div className="setting-item-info">
        <div className="setting-item-name">{name}</div>
        {description && <div className="setting-item-description">{description}</div>}
      </div>
      <div className="setting-item-control">{children}</div>
    </div>
  );
}

export function Toggle({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <div className={`checkbox-container${value ? " is-enabled" : ""}`} role="switch" aria-checked={value} aria-label={label} onClick={() => onChange(!value)}>
      <input type="checkbox" checked={value} readOnly tabIndex={-1} />
    </div>
  );
}
