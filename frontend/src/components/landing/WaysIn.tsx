import { DemoButton } from "@/components/auth/DemoButton";
import { ButtonLink } from "@/components/ui/Button";
import type { AuthOptions } from "@/lib/api";
import { waysIn } from "@/lib/visitor";
import styles from "./WaysIn.module.css";

/** The best way to start on this server, and one other. */
export function WaysIn({ options }: { options: AuthOptions }) {
  return (
    <div className={styles.ways}>
      {waysIn(options).slice(0, 2).map((way, i) => {
        const look = { size: "large", variant: i === 0 ? "primary" : "secondary" } as const;
        if (way === "demo") return <DemoButton key={way} {...look} />;
        if (way === "register") return <ButtonLink key={way} href="/register" {...look}>Create an account</ButtonLink>;
        return <ButtonLink key={way} href="/login" {...look}>Sign in</ButtonLink>;
      })}
    </div>
  );
}
