import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/ui/Logo";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import styles from "./SiteHeader.module.css";

export function SiteHeader({ links, children }: { links?: ReactNode; children?: ReactNode }) {
  return (
    <header className={styles.header}>
      <div className={styles.row}>
        <Link href="/" className={styles.home} aria-label="Quanta, start page">
          <Logo />
        </Link>
        {links && <nav className={styles.links} aria-label="On this page">{links}</nav>}
        <div className={styles.actions}>
          <ThemeToggle />
          {children}
        </div>
      </div>
    </header>
  );
}
