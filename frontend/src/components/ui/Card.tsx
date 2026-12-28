import type { ReactNode } from "react";
import styles from "./Card.module.css";

/** A framed part of a page. `tone="accent"` is for the one that matters most. */
export function Card({ tone = "plain", className = "", children }: { tone?: "plain" | "accent"; className?: string; children: ReactNode }) {
  return <div className={`${styles.card} ${styles[tone]} ${className}`}>{children}</div>;
}
