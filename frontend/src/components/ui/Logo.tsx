import styles from "./Logo.module.css";

/** The mark and the name. */
export function Logo({ size = 32 }: { size?: number }) {
  return (
    <span className={styles.logo}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/quanta.svg" alt="" width={size} height={size} />
      Quanta
    </span>
  );
}
