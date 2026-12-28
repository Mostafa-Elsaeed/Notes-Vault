import { useState } from "react";

/** Runs what a form or button does, once at a time, and keeps what went wrong for the user. */
export function useSubmit(action: () => Promise<void>, explain: (e: Error & { status?: number }) => string = (e) => e.message) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e?: { preventDefault: () => void }) => {
    e?.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (problem) {
      setError(explain(problem as Error));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, submit };
}
