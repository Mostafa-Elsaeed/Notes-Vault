"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Workspace } from "@/components/workspace/Workspace";
import { api, ApiError, type VaultInfo } from "@/lib/api";
import { setFeatures } from "@/lib/features";

const WELCOME = `# Welcome to Quanta

This is your new vault. Notes are stored in the server's database, one vault per user.

## Things to try
- Press **Ctrl + N** to create a note and **Ctrl + O** to jump between notes.
- Link notes with [[Second note]]: clicking an unresolved link creates the note.
- Press **Ctrl + P** for the command palette and **Ctrl + E** to toggle reading view.
- Add #tags, ==highlights== and tasks:
  - [ ] Write my first note
  - [x] Open this vault

> [!tip] Live preview
> Markdown syntax is hidden except on the line you are editing.
`;

/**
 * Loads the user's vaults, creating a first vault on first sign-in. Shared across calls so a double-run effect
 * (React strict mode) creates it once; if another tab won the race the 409 is answered by listing again.
 */
let bootstrap: Promise<VaultInfo[]> | null = null;
function loadVaults() {
  bootstrap ??= (async () => {
    const vaults = await api.vaults.list();
    if (vaults.length > 0) return vaults;
    try {
      const vault = await api.vaults.create("My Vault");
      await api.files.write(vault.id, "Welcome.md", WELCOME);
      return [vault];
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) return api.vaults.list();
      throw e;
    }
  })().finally(() => {
    bootstrap = null;
  });
  return bootstrap;
}

export default function Home() {
  const router = useRouter();
  const [state, setState] = useState<{ email: string; isAdmin: boolean; vaults: VaultInfo[]; current: VaultInfo } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const me = await api.auth.me();
        setFeatures(me.features);
        const vaults = await loadVaults();
        const last = localStorage.getItem("notesvault.lastVault");
        const current = vaults.find((v) => v.id === last) ?? vaults[0];
        localStorage.setItem("notesvault.lastVault", current.id);
        setState({ email: me.email, isAdmin: me.isAdmin, vaults, current });
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          const options = await api.auth.options().catch(() => null);
          router.replace(options?.needsSetup ? "/setup" : "/login");
        }
        else setError((e as Error).message);
      }
    })();
  }, [router]);

  if (error) {
    return (
      <div className="app-loading">
        <p>Could not reach the server: {error}</p>
        <button onClick={() => location.reload()}>Retry</button>
      </div>
    );
  }
  if (!state) return <div className="app-loading">Loading…</div>;
  return <Workspace key={state.current.id} vaultInfo={state.current} vaults={state.vaults} email={state.email} isAdmin={state.isAdmin} />;
}
