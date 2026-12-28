import type { ButtonHTMLAttributes, ReactNode } from "react";
import styles from "./IconButton.module.css";

/** Only an icon, so it needs a `label` for screen readers and as a tooltip. */
export function IconButton({ label, children, ...rest }: { label: string; children: ReactNode } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...rest} className={styles.button} aria-label={label} title={label}>
      {children}
    </button>
  );
}
