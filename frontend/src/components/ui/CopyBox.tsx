"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import styles from "./CopyBox.module.css";
import { IconButton } from "./IconButton";

/** Text for a terminal or a file, with a button that copies it. */
export function CopyBox({ title, text }: { title: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    // Without HTTPS browsers have no clipboard; the text can still be selected.
    await navigator.clipboard?.writeText(text);
    setCopied(!!navigator.clipboard);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className={styles.box}>
      <div className={styles.head}>
        <span>{title}</span>
        <IconButton label={copied ? "Copied" : `Copy ${title}`} onClick={() => void copy()}>
          {copied ? <Check size={16} /> : <Copy size={16} />}
        </IconButton>
      </div>
      <pre tabIndex={0}>{text}</pre>
    </div>
  );
}
