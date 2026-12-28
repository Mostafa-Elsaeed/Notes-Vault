import { CLOUDCODES, DOCS, GITHUB } from "@/lib/links";
import styles from "./SiteFooter.module.css";

export function SiteFooter() {
  return (
    <footer className={styles.footer}>
      <div className={styles.row}>
        <span>
          Quanta is developed by <a href={CLOUDCODES} target="_blank" rel="noopener">CloudCodes</a>
        </span>
        <nav className={styles.links} aria-label="More about Quanta">
          <a href={GITHUB} target="_blank" rel="noopener">Source code</a>
          <a href={DOCS} target="_blank" rel="noopener">Install it</a>
          <a href={CLOUDCODES} target="_blank" rel="noopener">cloudcodes.uk</a>
        </nav>
      </div>
    </footer>
  );
}
