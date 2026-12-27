"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "@/components/Logo";
import { RepeatPassword } from "@/components/RepeatPassword";
import { api } from "@/lib/api";
import { isOn, setFeatures } from "@/lib/features";
import { startsEmpty } from "@/lib/firstVault";
import { LinkSetup } from "./LinkSetup";

/** First run: the admin pastes the token the server printed in its log and creates the admin account. */
export default function SetupPage() {
  const router = useRouter();
  const [token, setToken] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.setup(token, email, password);
      const me = await api.auth.me();
      setFeatures(me.features);
      if (isOn("peers") && (await startsEmpty())) setAdmin(me.email);
      else router.replace("/");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (admin) return <LinkSetup email={admin} />;

  return (
    <div className="login-screen">
      <form className="login-card" onSubmit={submit}>
        <Logo />
        <h1>Set up Quanta</h1>
        <p className="login-hint">
          This server has no admin yet. Copy the setup token from the server&apos;s log (for example{" "}
          <code>docker compose logs notes-vault</code>) and create the admin account. To make an existing account the admin, enter
          its email and password. If you have another Quanta server to sync with, use the same email and password as there.
        </p>
        <label>
          Setup token
          <input required autoFocus spellCheck={false} autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} />
        </label>
        <label>
          Admin email
          <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Password
          <input
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <p className="login-hint">At least 8 characters with upper and lower case, a digit and a symbol.</p>
        <RepeatPassword password={password} />
        {error && <p className="login-error">{error}</p>}
        <button className="mod-cta" type="submit" disabled={busy}>
          {busy ? "Please wait…" : "Create admin account"}
        </button>
      </form>
    </div>
  );
}
