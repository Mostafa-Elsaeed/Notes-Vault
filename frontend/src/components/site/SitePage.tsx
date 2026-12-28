import type { ReactNode } from "react";
import { displayFont } from "./font";
import { SiteFooter } from "./SiteFooter";
import { SiteHeader } from "./SiteHeader";
import styles from "./SitePage.module.css";

/** The frame of every page before signing in: the head with `links` and `actions`, the content, and the foot. */
export function SitePage({ links, actions, children }: { links?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className={`${styles.page} ${displayFont.variable}`}>
      <div className={styles.backdrop} aria-hidden />
      <SiteHeader links={links}>{actions}</SiteHeader>
      <main className={styles.main}>{children}</main>
      <SiteFooter />
    </div>
  );
}
