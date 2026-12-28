import type { ReactNode } from "react";
import { displayFont } from "./font";
import { SiteFooter } from "./SiteFooter";
import { SiteHeader } from "./SiteHeader";
import styles from "./SitePage.module.css";

/** The frame of every page before signing in: the head the content, and the foot. */
export function SitePage({ children }: { children: ReactNode }) {
  return (
    <div className={`${styles.page} ${displayFont.variable}`}>
      <div className={styles.backdrop} aria-hidden />
      <SiteHeader />
      <main className={styles.main}>{children}</main>
      <SiteFooter />
    </div>
  );
}
