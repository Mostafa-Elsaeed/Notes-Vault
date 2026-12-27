"use client";

// Small building blocks shared by the workspace, named after their Obsidian counterparts:
// Menu (context menus), Notice (toasts) and Modal.

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

// ---------- Menu ----------

export interface MenuItem {
  title?: string;
  icon?: ReactNode;
  danger?: boolean;
  separator?: boolean;
  onClick?: () => void;
}

export interface MenuState {
  x: number;
  y: number;
  items: MenuItem[];
}

export function Menu({ menu, onClose }: { menu: MenuState; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: menu.x, y: menu.y });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setPos({
      x: Math.max(8, Math.min(menu.x, window.innerWidth - width - 8)),
      y: Math.max(8, Math.min(menu.y, window.innerHeight - height - 8)),
    });
  }, [menu]);

  useEffect(() => {
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return;
      if (e.type === "mousedown" && ref.current?.contains(e.target as Node)) return;
      onClose();
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", close);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", close);
      window.removeEventListener("blur", close);
    };
  }, [onClose]);

  return (
    <div className="menu" ref={ref} style={{ left: pos.x, top: pos.y }} role="menu">
      {menu.items.map((item, i) =>
        item.separator ? (
          <div key={i} className="menu-separator" />
        ) : (
          <div
            key={i}
            role="menuitem"
            className={`menu-item${item.danger ? " is-warning" : ""}`}
            onClick={() => {
              onClose();
              item.onClick?.();
            }}
          >
            <span className="menu-item-icon">{item.icon}</span>
            <span className="menu-item-title">{item.title}</span>
          </div>
        ),
      )}
    </div>
  );
}

// ---------- Notice ----------

export interface NoticeItem {
  id: number;
  message: string;
}

export function Notices({ notices, dismiss }: { notices: NoticeItem[]; dismiss: (id: number) => void }) {
  return (
    <div className="notice-container">
      {notices.map((n) => (
        <div key={n.id} className="notice" onClick={() => dismiss(n.id)}>
          {n.message}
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
    // With a menu open, a card in the hand or keys being chosen, Escape is for that. It is asked first (capture), while they are still there.
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !document.querySelector(".menu, .is-recording, body.is-dragging-card") && onClose();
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
          <select className="dropdown modal-input" autoFocus aria-label={request.title} value={value} onChange={(e) => setValue(e.target.value)}>
            {request.options?.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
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
