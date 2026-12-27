"use client";

import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Logo } from "@/components/Logo";
import { api, ApiError, type PublicNote } from "@/lib/api";
import { useCodeColors } from "@/lib/code/useCodeColors";
import { renderMarkdown } from "@/lib/markdown";
import { publicVault } from "@/lib/publicVault";

export function SharedNote() {
  const { token } = useParams<{ token: string }>();
  const [note, setNote] = useState<PublicNote | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    () =>
      api.publicShares.read(token).then(
        (n) => {
          setNote(n);
          setError(null);
        },
        (e) => setError((e as Error).message),
      ),
    [token],
  );
  useEffect(() => void load(), [load]);

  // Visitors have no settings here: follow their system's light or dark mode.
  useEffect(() => {
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.body.classList.toggle("theme-dark", dark.matches);
      document.body.classList.toggle("theme-light", !dark.matches);
    };
    apply();
    dark.addEventListener("change", apply);
    return () => dark.removeEventListener("change", apply);
  }, []);

  const html = useMemo(() => (note && !note.locked ? renderMarkdown(note.content ?? "", "", publicVault(note.images ?? {})) : ""), [note]);

  const article = useRef<HTMLDivElement>(null);
  useCodeColors(article, html, true);

  if (error) {
    return (
      <div className="app-loading">
        <p>{error}</p>
      </div>
    );
  }
  if (!note) return <div className="app-loading">Loading…</div>;
  if (note.locked) return <UnlockForm token={token} onUnlocked={load} />;

  return (
    <main className="shared-note-page">
      <title>{note.title ?? "Shared note"}</title>
      <article className="shared-note-content markdown-rendered">
        <h1 className="inline-title">{note.title}</h1>
        <div ref={article} dangerouslySetInnerHTML={{ __html: html }} />
        {note.modifiedAt && <footer className="shared-note-footer">Last changed {new Date(note.modifiedAt).toLocaleString()}</footer>}
        <div className="shared-note-footer shared-note-brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/quanta.svg" alt="" width={20} height={20} /> Shared with Quanta
        </div>
      </article>
    </main>
  );
}

function UnlockForm({ token, onUnlocked }: { token: string; onUnlocked: () => Promise<void> }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.publicShares.unlock(token, password);
      await onUnlocked();
    } catch (err) {
      setError(err instanceof ApiError && err.status === 429 ? "Too many attempts. Wait a minute and try again." : (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-screen">
      <form className="login-card" onSubmit={submit}>
        <Logo />
        <h1>This note is protected</h1>
        <label>
          Password
          <input type="password" autoComplete="off" required autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p className="login-error">{error}</p>}
        <button className="mod-cta" type="submit" disabled={busy}>
          {busy ? "Please wait…" : "Open note"}
        </button>
      </form>
    </div>
  );
}
