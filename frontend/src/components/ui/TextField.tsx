import { type InputHTMLAttributes, type ReactNode, type Ref, useId } from "react";
import styles from "./TextField.module.css";

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "className"> {
  label: string;
  icon?: ReactNode;
  /** Below the field; an error takes its place and is read out. */
  hint?: ReactNode;
  error?: string | null;
  /** At the end of the field, such as a button */
  end?: ReactNode;
  ref?: Ref<HTMLInputElement>;
}

/** A field with its name above it, and with room for an icon, a hint and an error. */
export function TextField({ label, icon, hint, error, end, ref, ...input }: TextFieldProps) {
  const id = useId();
  const note = error || hint;
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      <div className={styles.box}>
        {icon && <span className={styles.icon} aria-hidden>{icon}</span>}
        <input
          {...input}
          ref={ref}
          id={id}
          className={styles.input}
          data-icon={!!icon}
          data-end={!!end}
          aria-invalid={!!error}
          aria-describedby={note ? `${id}-note` : undefined}
        />
        {end && <span className={styles.end}>{end}</span>}
      </div>
      {note && (
        <div id={`${id}-note`} className={error ? styles.error : styles.hint} role={error ? "alert" : undefined}>
          {note}
        </div>
      )}
    </div>
  );
}
