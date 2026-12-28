"use client";

import { Archive, FilePlus2, RefreshCw, Server } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Select } from "@/components/Select";
import { Logo } from "@/components/Logo";
import { api, type PeerFlow, type PeerSyncStatus, type VaultInfo } from "@/lib/api";
import { loadVaults } from "@/lib/firstVault";
import { accountsText, serverLabel, syncPeer } from "@/lib/peerSync";

type Step = "choose" | "link" | "syncing" | "done";

/** Second step of the first run: start with a new vault, or bring everything over from another Quanta server. */
export function LinkSetup({ email }: { email: string }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>("choose");
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  const [flow, setFlow] = useState<PeerFlow>("both");
  const [status, setStatus] = useState<PeerSyncStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [vaults, setVaults] = useState<VaultInfo[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [server, setServer] = useState("");
  const [busy, setBusy] = useState(false);

  const startNew = async () => {
    setBusy(true);
    setError(null);
    try {
      await loadVaults();
      router.replace("/");
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  const link = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatus(null);
    setStep("syncing");
    try {
      // From an attempt that did not work out: a link that never synced holds nothing yet.
      for (const old of (await api.admin.peers()).links) {
        if (old.direction === "outgoing" && !old.lastSyncOk) await api.admin.deletePeer(old.id);
      }
      const made = await api.admin.connectPeer({ url, key, intervalMinutes: 15, flow });
      setServer(serverLabel(made));
      const result = await syncPeer(made.id, setStatus);
      const accounts = accountsText(result.accounts, serverLabel(made));
      setNotes([...(accounts ? [accounts] : []), ...result.warnings.slice(0, 5)]);
      setVaults(await api.vaults.list());
      setStep("done");
    } catch (err) {
      setError((err as Error).message);
      setStep("link");
    }
  };

  const otherAccount = async () => {
    await api.auth.logout().catch(() => {});
    router.replace("/login");
  };

  return (
    <div className="login-screen">
      {step === "choose" && (
        <div className="login-card">
          <Logo />
          <h1>Where are your notes?</h1>
          <button type="button" className="setup-choice" disabled={busy} onClick={() => void startNew()}>
            <FilePlus2 size={20} />
            <strong>Start with a new vault</strong>
            <span>This is my first Quanta server.</span>
          </button>
          <button type="button" className="setup-choice" disabled={busy} onClick={() => setStep("link")}>
            <Server size={20} />
            <strong>Sync with another server</strong>
            <span>Bring over all accounts, vaults and notes, and keep both servers in step or this one as a backup.</span>
          </button>
          {error && <p className="login-error" role="alert">{error}</p>}
          <p className="login-hint">You can also link servers later, in the settings.</p>
        </div>
      )}

      {step === "link" && (
        <form className="login-card" onSubmit={link}>
          <Logo />
          <h1>Sync with another server</h1>
          <ol className="setup-steps">
            <li>On the other server, open <b>Settings → Linked servers</b> as an admin.</li>
            <li>Press <b>Create key</b> and copy the key.</li>
            <li>Enter that server&apos;s address and the key here.</li>
          </ol>
          <label>
            Address of the other server
            <input required autoFocus inputMode="url" autoCapitalize="none" spellCheck={false} placeholder="https://notes.example.com" value={url} onChange={(e) => setUrl(e.target.value)} />
          </label>
          {url.trim().startsWith("http://") && (
            <p className="login-error">Without HTTPS, notes travel unencrypted. Use this only on a private network.</p>
          )}
          <label>
            Key
            <input required type="password" autoComplete="off" placeholder="nvp_…" value={key} onChange={(e) => setKey(e.target.value)} />
          </label>
          <label>
            Direction
            <Select
              value={flow}
              options={[
                { value: "both", label: "Both ways" },
                { value: "receive", label: "Backup: this server only receives" },
              ]}
              onChange={setFlow}
            />
          </label>
          <p className="setup-text">
            If <b>{email}</b> has an account there, the two become one, with the password of the other server.
          </p>
          {error && <p className="login-error" role="alert">{error}</p>}
          <button className="mod-cta" type="submit">Link and sync</button>
          <button type="button" onClick={() => { setError(null); setStep("choose"); }}>Back</button>
        </form>
      )}

      {step === "syncing" && (
        <div className="login-card" role="status">
          <Logo />
          <h1>Syncing…</h1>
          <p className="setup-text">
            <RefreshCw size={14} className="gh-spin" /> {status ? `${status.received} received, ${status.sent} sent so far` : "Connecting to the other server"}
          </p>
          <p className="setup-text">With many notes this can take a few minutes. Keep this page open.</p>
        </div>
      )}

      {step === "done" && (
        <div className="login-card">
          <Logo />
          <h1>{vaults.length > 0 ? "Everything is here" : "The servers are linked"}</h1>
          {vaults.length > 0 ? (
            <>
              <p className="setup-text">Your vaults from {server}:</p>
              <ul className="setup-vaults">
                {vaults.map((v) => (
                  <li key={v.id}><Archive size={16} /> {v.name}</li>
                ))}
              </ul>
            </>
          ) : (
            <p className="setup-text">
              <b>{email}</b> has no vaults on {server}. The vaults there belong to other accounts, and those accounts work on this
              server now, with the same email and password.
            </p>
          )}
          {notes.map((n) => <p key={n} className="setup-text">{n}</p>)}
          <p className="login-hint">{flow === "receive" ? "This server gets the changes every 15 minutes." : "The servers sync every 15 minutes."} You can change that under Settings → Linked servers.</p>
          <button type="button" className="mod-cta" disabled={busy} onClick={() => void startNew()}>
            {vaults.length > 0 ? "Open my notes" : "Start with a new vault"}
          </button>
          {vaults.length === 0 && <button type="button" onClick={() => void otherAccount()}>Sign in with another account</button>}
          {error && <p className="login-error" role="alert">{error}</p>}
        </div>
      )}
    </div>
  );
}
