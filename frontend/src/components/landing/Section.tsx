import type { ReactNode } from "react";
import styles from "./Section.module.css";

/** One part of the landing page, which the links in the head can go to */
export function Section({ id, title, intro, children }: { id?: string; title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className={styles.section}>
      <header className={styles.head}>
        <h2>{title}</h2>
        {intro && <p>{intro}</p>}
      </header>
      {children}
    </section>
  );
}
