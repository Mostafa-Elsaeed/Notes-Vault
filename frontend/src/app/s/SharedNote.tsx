"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { FormCard } from "@/components/auth/FormCard";
import { useSubmit } from "@/components/auth/useSubmit";
import { Button } from "@/components/ui/Button";
import { Logo } from "@/components/ui/Logo";
import { PasswordField } from "@/components/ui/PasswordField";
import { applyTheme } from "@/lib/theme";
import { api, type PublicNote } from "@/lib/api";
import { tokenIn } from "@/lib/shares";
import { NoteArticle } from "./NoteArticle";
import { SharedFolder } from "./SharedFolder";

const neverChanges = () => () => {};

export function SharedNote() {
  // The page is made before anyone asks for it, so the token is there only in the browser.
  const token = useSyncExternalStore(neverChanges, () => tokenIn(location.pathname), () => null);
  return token === null ? <div className="app-loading">Loading…</div> : <Shared token={token} />;
}

function Shared({ token }: { token: string }) {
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
    const apply = () => applyTheme(dark.matches ? "dark" : "light");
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
  const { busy, error, submit } = useSubmit(
    async () => {
      await api.publicShares.unlock(token, password);
      await onUnlocked();
    },
    (e) => (e.status === 429 ? "Too many attempts. Wait a minute and try again." : e.message),
  );

  return (
    <div className="shared-locked">
      <Logo />
      <FormCard title="This page is protected" intro="Enter the password that came with the link." onSubmit={submit}>
        <PasswordField autoComplete="off" required autoFocus value={password} onChange={(e) => setPassword(e.target.value)} error={error} />
        <Button type="submit" variant="primary" size="large" wide busy={busy}>Open</Button>
      </FormCard>
    </div>
  );
}
