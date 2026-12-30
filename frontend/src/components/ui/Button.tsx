import { LoaderCircle } from "@/components/ui/appIcons";
import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import styles from "./Button.module.css";

interface Look {
  variant?: "primary" | "secondary" | "quiet";
  size?: "medium" | "large";
  icon?: ReactNode;
  iconEnd?: ReactNode;
  /** As wide as what it is in */
  wide?: boolean;
  children: ReactNode;
}

const classOf = ({ variant = "secondary", size = "medium", wide }: Omit<Look, "children">) =>
  [styles.button, styles[variant], styles[size], wide && styles.wide].filter(Boolean).join(" ");

/** A button with text. While `busy` it cannot be pressed and shows that something is happening. */
export function Button({ variant, size, wide, icon, iconEnd, busy, children, disabled, type = "button", ...rest }: Look & { busy?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button {...rest} type={type} className={classOf({ variant, size, wide })} disabled={disabled || busy} aria-busy={busy}>
      {busy ? <LoaderCircle className={styles.spin} size={18} /> : icon}
      <span>{children}</span>
      {iconEnd}
    </button>
  );
}

/** Looks the same, but goes somewhere. Other sites open in a new tab. */
export function ButtonLink({ href, icon, iconEnd, children, ...look }: Look & { href: string }) {
  const outside = href.startsWith("http");
  const content = (
    <>
      {icon}
      <span>{children}</span>
      {iconEnd}
    </>
  );
  return outside ? (
    <a href={href} target="_blank" rel="noopener" className={classOf(look)}>{content}</a>
  ) : (
    <Link href={href} className={classOf(look)}>{content}</Link>
  );
}
