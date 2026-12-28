"use client";

import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Logo } from "@/components/Logo";
import { api, ApiError, type PublicNote } from "@/lib/api";
import { NoteArticle } from "./NoteArticle";
import { SharedFolder } from "./SharedFolder";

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

  if (error) {
    return (
      <div className="app-loading">
        <p>{error}</p>
      </div>
    );
  }
  if (!note) return <div className="app-loading">Loading…</div>;
  if (note.locked) return <UnlockForm token={token} onUnlocked={load} />;

  if (note.files) return <SharedFolder token={token} folder={note} onLocked={load} />;

  return (
    <main className="shared-note-page">
      <title>{note.title ?? "Shared note"}</title>
      <NoteArticle note={note} />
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
        <h1>This page is protected</h1>
        <label>
          Password
          <input type="password" autoComplete="off" required autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p className="login-error">{error}</p>}
        <button className="mod-cta" type="submit" disabled={busy}>
          {busy ? "Please wait…" : "Open"}
        </button>
      </form>
    </div>
  );
}
