"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Workspace } from "@/components/workspace/Workspace";
import { api, ApiError, type VaultInfo } from "@/lib/api";
import { isOn, setFeatures } from "@/lib/features";
import { loadVaults, startsEmpty } from "@/lib/firstVault";

export default function Home() {
  const router = useRouter();
  const [state, setState] = useState<{ email: string; isAdmin: boolean; vaults: VaultInfo[]; current: VaultInfo } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const me = await api.auth.me();
        setFeatures(me.features);
        // A new server first asks where its notes come from: see /setup.
        if (me.isAdmin && isOn("peers") && (await startsEmpty())) return router.replace("/setup");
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
  return <Workspace key={state.current.id} vaultInfo={state.current} vaults={state.vaults} setVaults={(vaults) => setState((s) => s && { ...s, vaults })} email={state.email} isAdmin={state.isAdmin} />;
}
