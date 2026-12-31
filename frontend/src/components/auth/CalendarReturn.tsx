"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Message } from "@/components/ui/Message";
import { api, ApiError } from "@/lib/api";
import { SETTINGS_ADDRESS } from "@/lib/opened";
import { AuthCard } from "./AuthCard";

/** The code works once, and React may run an effect twice. */
let finishing: Promise<unknown> | null = null;

async function finish() {
  const params = new URLSearchParams(location.search);
  history.replaceState(null, "", location.pathname);
  const [state, code] = [params.get("state"), params.get("code")];
  if (params.get("error") === "access_denied") throw new Error("You did not allow it, so nothing was connected.");
  if (!state || !code) throw new Error("The sign-in did not work. Try to connect again.");
  await api.calendars.finishConnect(state, code);
}

/** This server's cookie does not come along when another site sends the browser here. So this page only takes the code, and asks the server itself. */
export function CalendarReturn() {
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    finishing ??= finish();
    finishing.then(
      () => location.replace(SETTINGS_ADDRESS),
      (e) => setError(e instanceof ApiError && e.status === 401 ? "Sign in to Quanta in this browser first, and then connect again." : (e as Error).message),
    );
  }, []);
  return (
    <AuthCard title={error ? "Not connected" : "Connecting your calendar"} intro={error ? undefined : "This takes a moment."} footer={error && <Link href={SETTINGS_ADDRESS}>Back to Quanta</Link>}>
      {error && <Message tone="error">{error}</Message>}
    </AuthCard>
  );
}
