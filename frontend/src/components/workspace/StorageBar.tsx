"use client";

// How much the user has stored, shown under the vault name in the left sidebar. With a limit it fills a bar; without one
// it just shows the size and "Unlimited". The per-vault sizes are used by the vault menu.

import { useCallback, useEffect, useState } from "react";
import { api, type StorageStatus } from "@/lib/api";
import { humanBytes, usageLevel, usagePercent } from "@/lib/quota";

/** Loads the storage status while the feature is on, and refreshes it on return to the tab. */
export function useStorageStatus(enabled: boolean): [StorageStatus | null, () => void] {
  const [status, setStatus] = useState<StorageStatus | null>(null);

  const load = useCallback(() => {
    if (!enabled) return;
    // A size the user only glances at: a failure just leaves the last number, or none.
    api.auth
      .storage()
      .then(setStatus)
      .catch(() => {});
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    load();
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [enabled, load]);

  // Ignore any earlier status while the feature is off, rather than clearing it from inside the effect.
  return [enabled ? status : null, load];
}

export function StorageBar({ status }: { status: StorageStatus | null }) {
  if (!status) return null;

  const { usedBytes, limitBytes } = status;
  const limited = limitBytes > 0;
  const percent = usagePercent(usedBytes, limitBytes);

  return (
    <div className="storage-bar">
      <div className="storage-bar-head">
        <span className="storage-bar-used">{humanBytes(usedBytes)}</span>
        <span className="storage-bar-total">{limited ? `of ${humanBytes(limitBytes)}` : "Unlimited"}</span>
      </div>
      {limited && (
        <div
          className="storage-bar-track"
          data-level={usageLevel(usedBytes, limitBytes)}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-label={`Storage used: ${humanBytes(usedBytes)} of ${humanBytes(limitBytes)}`}
        >
          <div className="storage-bar-fill" style={{ width: `${percent}%` }} />
        </div>
      )}
    </div>
  );
}
