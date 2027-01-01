"use client";

import { useRouter } from "next/navigation";
import { setFingerprint, useFingerprint } from "@/lib/androidApp";
import { signOut } from "@/lib/signOut";
import { Setting, Toggle } from "./ui";
import { VaultBackup } from "./VaultBackup";
import { useWorkspace } from "./WorkspaceContext";

export function AccountSettings() {
  const ws = useWorkspace();
  const router = useRouter();
  const fingerprint = useFingerprint();
  return (
    <>
      <h2>Account</h2>
      <Setting name="Signed in as" description={ws.email}>
        <button
          onClick={async () => {
            try {
              await signOut(ws.saves);
              router.replace("/login");
            } catch (e) {
              ws.notice((e as Error).message);
            }
          }}
        >
          Log out
        </button>
      </Setting>
      {fingerprint !== "none" && (
        <Setting name="Fingerprint" description="Ask for your fingerprint when the app opens, and sign in with it. For this device only; your password is kept on it, encrypted.">
          <Toggle label="Fingerprint" value={fingerprint === "on"} onChange={(on) => setFingerprint(on, ws.email)} />
        </Setting>
      )}
      <VaultBackup />
    </>
  );
}
