"use client";

import { Play } from "@/components/ui/appIcons";
import { useRouter } from "next/navigation";
import type { ComponentProps } from "react";
import { Button } from "@/components/ui/Button";
import { Message } from "@/components/ui/Message";
import { api } from "@/lib/api";
import { useSubmit } from "./useSubmit";
import styles from "./DemoButton.module.css";

/** Makes a demo account for this visitor and opens it. */
export function DemoButton({ children = "Try the demo", ...look }: Partial<Pick<ComponentProps<typeof Button>, "variant" | "size" | "wide" | "children">>) {
  const router = useRouter();
  const { busy, error, submit } = useSubmit(
    async () => {
      await api.auth.startDemo();
      router.push("/");
    },
    (e) => (e.status === 429 ? "Many people are starting the demo right now. Try again in a minute." : e.message),
  );
  return (
    <div className={styles.demo} data-wide={look.wide}>
      <Button {...look} icon={<Play size={18} />} busy={busy} onClick={() => void submit()}>
        {busy ? "Preparing your vault…" : children}
      </Button>
      {error && <Message tone="error">{error}</Message>}
    </div>
  );
}
