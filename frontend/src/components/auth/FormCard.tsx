import type { FormEventHandler, ReactNode } from "react";
import styles from "./FormCard.module.css";

export interface FormCardProps {
  title: string;
  intro?: ReactNode;
  /** Makes it a form. */
  onSubmit?: FormEventHandler;
  /** Below the line at the end: the other way in */
  footer?: ReactNode;
  children?: ReactNode;
}

/** One card in the middle of the page */
export function FormCard({ title, intro, onSubmit, footer, children }: FormCardProps) {
  const Body = onSubmit ? "form" : "div";
  return (
    <div className={styles.center}>
      <div className={styles.card}>
        <header>
          <h1>{title}</h1>
          {intro && <p>{intro}</p>}
        </header>
        <Body className={styles.body} onSubmit={onSubmit}>{children}</Body>
        {footer && <footer>{footer}</footer>}
      </div>
    </div>
  );
}

export const OrLine = ({ children }: { children: ReactNode }) => <div className={styles.or}>{children}</div>;
