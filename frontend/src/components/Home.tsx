"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { DemoBanner } from "@/components/DemoBanner";
import { Workspace } from "@/components/workspace/Workspace";
import { whenInAndroidApp } from "@/lib/androidApp";
import { api, ApiError, type Me, type VaultInfo } from "@/lib/api";
import { isOn, setFeatures } from "@/lib/features";
import { loadVaults, openWelcome, startsEmpty } from "@/lib/firstVault";
import { SIGNED_IN } from "@/lib/visitor";

/**
 * The workspace of whoever is signed in. `guest` is what others see; without it they go to the sign-in page. It also shows while
 * asking who this is: after a click on a link in another site, the browser keeps the cookie back at first.
 */
export function Home({ guest }: { guest?: ReactNode }) {
  const router = useRouter();
  const [state, setState] = useState<{ me: Me; vaults: VaultInfo[]; current: VaultInfo } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hasGuestPage = !!guest;

  const load = useCallback(async () => {
    try {
      const me = await api.auth.me();
      setFeatures(me.features);
      // A new server first asks where its notes come from: see /setup.
      if (me.isAdmin && isOn("peers") && (await startsEmpty())) return router.replace("/setup");
      const vaults = await loadVaults();
      const last = localStorage.getItem("notesvault.lastVault");
      const current = vaults.find((v) => v.id === last) ?? vaults[0];
      localStorage.setItem("notesvault.lastVault", current.id);
      if (me.demoUntil) openWelcome(current.id);
      setState({ me, vaults, current });
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) return setError((e as Error).message);
      if (hasGuestPage) return;
      const options = await api.auth.options().catch(() => null);
      router.replace(options?.needsSetup ? "/setup" : "/login");
    }
  }, [router, hasGuestPage]);

  useEffect(() => {
    void (async () => load())();
    const again = () => void load();
    window.addEventListener(SIGNED_IN, again);
    return () => window.removeEventListener(SIGNED_IN, again);
  }, [load]);

  // The Android app has a sign-in screen of its own, and shows it instead of /login.
  const signedOut = hasGuestPage && !state;
  useEffect(() => (signedOut ? whenInAndroidApp(() => router.replace("/login")) : undefined), [signedOut, router]);

  if (error) {
    return (
      <div className="app-loading">
        <p>Could not reach the server: {error}</p>
        <button onClick={() => location.reload()}>Retry</button>
      </div>
    );
  }
  if (!state) return guest ?? <div className="app-loading">Loading…</div>;
  return (
    <>
      <Workspace key={state.current.id} vaultInfo={state.current} vaults={state.vaults} setVaults={(vaults) => setState((s) => s && { ...s, vaults })} email={state.me.email} isAdmin={state.me.isAdmin} />
      {state.me.demoUntil && <DemoBanner until={state.me.demoUntil} />}
    </>
  );
}
