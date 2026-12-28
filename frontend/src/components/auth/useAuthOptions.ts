"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, type AuthOptions } from "@/lib/api";

/** What this server offers visitors; null until it has answered. A server without an admin goes to the setup first. */
export function useAuthOptions() {
  const router = useRouter();
  const [options, setOptions] = useState<AuthOptions | null>(null);
  useEffect(() => {
    api.auth.options().then(
      (o) => (o.needsSetup ? router.replace("/setup") : setOptions(o)),
      () => {},
    );
  }, [router]);
  return options;
}
