import { CircleAlert, Info } from "@/components/ui/appIcons";
import type { ReactNode } from "react";
import styles from "./Message.module.css";

/** Says what happened. An error is read out at once. */
export function Message({ tone = "info", children }: { tone?: "info" | "error"; children: ReactNode }) {
  return (
    <div className={`${styles.message} ${styles[tone]}`} role={tone === "error" ? "alert" : "status"}>
      {tone === "error" ? <CircleAlert size={18} /> : <Info size={18} />}
      <div>{children}</div>
    </div>
  );
}
