"use client";

import { KeyRound } from "@/components/ui/appIcons";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Message } from "@/components/ui/Message";
import { TextField } from "@/components/ui/TextField";
import { api } from "@/lib/api";
import { isOn, setFeatures } from "@/lib/features";
import { startsEmpty } from "@/lib/firstVault";
import { AuthCard } from "./AuthCard";
import { EmailField } from "./EmailField";
import { LinkSetup } from "./LinkSetup";
import { NewPassword } from "./NewPassword";
import { useSubmit } from "./useSubmit";

/** First run: the admin pastes the token the server printed in its log and creates the admin account. */
export function SetupForm() {
  const router = useRouter();
  const [token, setToken] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  // Set once the account is there and only the question where the notes come from is left.
  const [admin, setAdmin] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const options = await api.auth.options().catch(() => null);
      if (!options || options.needsSetup) return;
      // The page may have been closed between the two steps.
      const me = await api.auth.me().catch(() => null);
      if (!me) return router.replace("/login");
      setFeatures(me.features);
      if (me.isAdmin && isOn("peers") && (await startsEmpty().catch(() => false))) setAdmin(me.email);
      else router.replace("/");
    })();
  }, [router]);

  const { busy, error, submit } = useSubmit(async () => {
    await api.setup(token, email, password);
    const me = await api.auth.me();
    setFeatures(me.features);
    if (isOn("peers") && (await startsEmpty())) setAdmin(me.email);
    else router.replace("/");
  });

  if (admin) return <LinkSetup email={admin} />;

  return (
    <AuthCard
      title="Set up Quanta"
      intro={<>This server has no admin yet. Copy the setup token from its log, for example with <code>docker compose logs notes-vault</code>.</>}
      onSubmit={submit}
    >
      <TextField label="Setup token" icon={<KeyRound size={18} />} required autoFocus spellCheck={false} autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} />
      <EmailField label="Admin email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <NewPassword value={password} onChange={setPassword} />
      <p>
        To make an existing account the admin, enter its email and password. If you have another Quanta server to sync with, use the same
        email and password as there.
      </p>
      {error && <Message tone="error">{error}</Message>}
      <Button type="submit" variant="primary" size="large" wide busy={busy}>Create admin account</Button>
    </AuthCard>
  );
}
