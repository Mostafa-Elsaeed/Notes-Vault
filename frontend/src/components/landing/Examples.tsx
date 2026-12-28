"use client";

import { useState } from "react";
import { Tabs } from "@/components/ui/Tabs";
import { EXAMPLES } from "./content";
import styles from "./Examples.module.css";

export function Examples() {
  const [id, setId] = useState(EXAMPLES[0].id);
  const shown = EXAMPLES.find((e) => e.id === id)!;
  return (
    <Tabs label="Examples" tabs={EXAMPLES} value={id} onChange={setId}>
      <div className={styles.example}>
        <div className={styles.text}>
          <h3>{shown.title}</h3>
          <p>{shown.text}</p>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img key={shown.id} src={`/landing/${shown.picture}.webp`} alt={shown.alt} width={1920} height={1200} loading="lazy" style={{ objectPosition: shown.focus }} />
      </div>
    </Tabs>
  );
}
