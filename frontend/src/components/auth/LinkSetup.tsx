"use client";

import { Archive, FilePlus2, KeyRound, RefreshCw, Server } from "@/components/ui/appIcons";
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Message } from "@/components/ui/Message";
import { Select } from "@/components/ui/Select";
import { TextField } from "@/components/ui/TextField";
import { api, type PeerFlow, type PeerSyncStatus, type VaultInfo } from "@/lib/api";
import { loadVaults } from "@/lib/firstVault";
import { accountsText, serverLabel, syncPeer } from "@/lib/peerSync";
import { AuthCard } from "./AuthCard";
import styles from "./LinkSetup.module.css";
import { useSubmit } from "./useSubmit";

type Step = "choose" | "link" | "syncing" | "done";

function Choice({ icon, title, note, disabled, onClick }: { icon: ReactNode; title: string; note: string; disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" className={styles.choice} disabled={disabled} onClick={onClick}>
      {icon}
      <strong>{title}</strong>
      <span>{note}</span>
    </button>
  );
}

/** Second step of the first run: start with a new vault, or bring everything over from another Quanta server. */
export function LinkSetup({ email }: { email: string }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>("choose");
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  const [flow, setFlow] = useState<PeerFlow>("both");
  const [status, setStatus] = useState<PeerSyncStatus | null>(null);
  const [vaults, setVaults] = useState<VaultInfo[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [server, setServer] = useState("");

  const start = useSubmit(async () => {
    await loadVaults();
    router.replace("/");
  });

  const link = useSubmit(async () => {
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
    } catch (problem) {
      setStep("link");
      throw problem;
    }
  });

  const otherAccount = async () => {
    await api.auth.logout().catch(() => {});
    router.replace("/login");
  };

  const problem = (text: string | null) => text && <Message tone="error">{text}</Message>;

  if (step === "choose") {
    return (
      <AuthCard title="Where are your notes?" footer="You can also link servers later, in the settings.">
        <Choice icon={<FilePlus2 size={20} />} title="Start with a new vault" note="This is my first Quanta server." disabled={start.busy} onClick={() => void start.submit()} />
        <Choice
          icon={<Server size={20} />}
          title="Sync with another server"
          note="Bring over all accounts, vaults and notes, and keep both servers in step or this one as a backup."
          disabled={start.busy}
          onClick={() => setStep("link")}
        />
        {problem(start.error)}
      </AuthCard>
    );
  }

  if (step === "link") {
    return (
      <AuthCard title="Sync with another server" onSubmit={link.submit}>
        <ol className={styles.steps}>
          <li>On the other server, open <b>Settings → Linked servers</b> as an admin.</li>
          <li>Press <b>Create key</b> and copy the key.</li>
          <li>Enter that server&apos;s address and the key here.</li>
        </ol>
        <TextField
          label="Address of the other server"
          icon={<Server size={18} />}
          required
          autoFocus
          inputMode="url"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="https://notes.example.com"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          error={url.trim().startsWith("http://") ? "Without HTTPS, notes travel unencrypted. Use this only on a private network." : null}
        />
        <TextField label="Key" icon={<KeyRound size={18} />} required type="password" autoComplete="off" placeholder="nvp_…" value={key} onChange={(e) => setKey(e.target.value)} />
        <div className={styles.direction}>
          <span>Direction</span>
          <Select
            aria-label="Direction"
            value={flow}
            options={[
              { value: "both", label: "Both ways" },
              { value: "receive", label: "Backup: this server only receives" },
            ]}
            onChange={setFlow}
          />
        </div>
        <p>
          If <b>{email}</b> has an account there, the two become one, with the password of the other server.
        </p>
        {problem(link.error)}
        <Button type="submit" variant="primary" size="large" wide>Link and sync</Button>
        <Button wide onClick={() => setStep("choose")}>Back</Button>
      </AuthCard>
    );
  }

  if (step === "syncing") {
    return (
      <AuthCard title="Syncing…" intro="With many notes this can take a few minutes. Keep this page open.">
        <p role="status">
          <RefreshCw size={14} className="gh-spin" /> {status ? `${status.received} received, ${status.sent} sent so far` : "Connecting to the other server"}
        </p>
      </AuthCard>
    );
  }

  const found = vaults.length > 0;
  return (
    <AuthCard
      title={found ? "Everything is here" : "The servers are linked"}
      footer={`${flow === "receive" ? "This server gets the changes every 15 minutes." : "The servers sync every 15 minutes."} You can change that under Settings → Linked servers.`}
    >
      {found ? (
        <>
          <p>Your vaults from {server}:</p>
          <ul className={styles.vaults}>
            {vaults.map((v) => (
              <li key={v.id}><Archive size={16} /> {v.name}</li>
            ))}
          </ul>
        </>
      ) : (
        <p>
          <b>{email}</b> has no vaults on {server}. The vaults there belong to other accounts, and those accounts work on this
          server now, with the same email and password.
        </p>
      )}
      {notes.map((n) => <p key={n}>{n}</p>)}
      <Button variant="primary" size="large" wide busy={start.busy} onClick={() => void start.submit()}>
        {found ? "Open my notes" : "Start with a new vault"}
      </Button>
      {!found && <Button wide onClick={() => void otherAccount()}>Sign in with another account</Button>}
      {problem(start.error)}
    </AuthCard>
  );
}
