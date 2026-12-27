"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "@/components/Logo";
import { RepeatPassword } from "@/components/RepeatPassword";
import { api } from "@/lib/api";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [allowRegistration, setAllowRegistration] = useState(true);

  useEffect(() => {
    api.auth.options().then(
      (o) => {
        if (o.needsSetup) router.replace("/setup");
        setAllowRegistration(o.allowRegistration);
      },
      () => {},
    );
  }, [router]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === "register") await api.auth.register(email, password);
      await api.auth.login(email, password);
      router.replace("/");
    } catch (err) {
      setError(
        mode === "login" && (err as { status?: number }).status === 401 ? "Wrong email or password." : (err as Error).message,
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-screen">
      <form className="login-card" onSubmit={submit}>
        <Logo />
        <h1>{mode === "login" ? "Sign in to your vaults" : "Create an account"}</h1>
        <label>
          Email
          <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
        </label>
        <label>
          Password
          <input
            type="password"
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            required
            minLength={mode === "register" ? 8 : undefined}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {mode === "register" && <p className="login-hint">At least 8 characters with upper and lower case, a digit and a symbol.</p>}
        {mode === "register" && <RepeatPassword password={password} />}
        {error && <p className="login-error">{error}</p>}
        <button className="mod-cta" type="submit" disabled={busy}>
          {busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
        </button>
        {allowRegistration && (
          <p className="login-switch">
            {mode === "login" ? "No account yet? " : "Already have an account? "}
            <a
              href="#"
              onClick={(e) => {
                e.preventDefault();
                setMode(mode === "login" ? "register" : "login");
                setError(null);
              }}
            >
              {mode === "login" ? "Create one" : "Sign in"}
            </a>
          </p>
        )}
      </form>
    </div>
  );
}
