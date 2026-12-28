import { Fragment } from "react";
import styles from "./Keys.module.css";

/** Keys to press together, such as `["Alt", "N"]`. */
export function Keys({ keys }: { keys: string[] }) {
  return (
    <span className={styles.keys}>
      {keys.map((key, i) => (
        <Fragment key={key}>
          {i > 0 && <span aria-hidden>+</span>}
          <kbd>{key}</kbd>
        </Fragment>
      ))}
    </span>
  );
}
