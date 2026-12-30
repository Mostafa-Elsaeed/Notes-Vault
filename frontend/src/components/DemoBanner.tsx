"use client";

import { X } from "@/components/ui/appIcons";
import { useEffect, useState } from "react";
import { IconButton } from "@/components/ui/IconButton";
import { timeLeft } from "@/lib/visitor";
import styles from "./DemoBanner.module.css";

/** Reminds visitors that what they write in the demo does not last. */
export function DemoBanner({ until }: { until: string }) {
  const [now, setNow] = useState(() => Date.now());
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  if (hidden) return null;
  return (
    <div className={styles.banner} role="status">
      <span>
        <strong>Demo vault.</strong> Try anything. It is deleted in {timeLeft(Date.parse(until), now)}.
      </span>
      <IconButton label="Hide this message" onClick={() => setHidden(true)}>
        <X size={16} />
      </IconButton>
    </div>
  );
}
