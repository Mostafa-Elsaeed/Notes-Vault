// The import of vaults, step by step: open the zip, choose where each vault goes, look at what would change, and only then write.

import { useRef, useState } from "react";
import { api } from "@/lib/api";
import { type Answer, compare, type Compared, type Comparison, type FoundVault, freeName, isPlugin, stepsFor, vaultsIn } from "@/lib/import/plan";
import { type Outcome, readFrom, runImport } from "@/lib/import/run";
import { openZip } from "@/lib/import/zip";
import { useWorkspace } from "./WorkspaceContext";

/** A vault of the user, or one of these. */
export const NEW = "new";
export const LEAVE_OUT = "";

export interface Part {
  found: FoundVault;
  target: string;
  /** What it is called as a new vault. */
  name: string;
  /** The new vault, once it is there: an import that was stopped goes on in it. */
  created?: string;
  comparison?: Comparison;
  answer: Answer;
  /** For single files, by their path. */
  answers: Record<string, Answer>;
  outcome?: Outcome;
}

export interface Busy {
  text: string;
  done: number;
  all: number;
}

export const answerFor = (part: Part) => (one: Compared) => part.answers[one.path] ?? part.answer;

export function useImport() {
  const ws = useWorkspace();
  const [parts, setParts] = useState<Part[]>([]);
  const [withPlugins, setWithPlugins] = useState(false);
  const [busy, setBusy] = useState<Busy | null>(null);
  const [error, setError] = useState("");
  const [isDone, setIsDone] = useState(false);
  const stop = useRef<AbortController | null>(null);

  const change = (nr: number, next: Partial<Part>) => setParts((all) => all.map((p, i) => (i === nr ? { ...p, ...next } : p)));

  /** One thing at a time, which can be stopped. */
  const work = async (text: string, what: (signal: AbortSignal) => Promise<void>) => {
    const control = new AbortController();
    stop.current = control;
    setError("");
    setBusy({ text, done: 0, all: 0 });
    try {
      await what(control.signal);
    } catch (e) {
      setError(control.signal.aborted ? "Stopped. What was imported until now stays. Import again to go on with the rest." : (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const wanted = (found: FoundVault, plugins: boolean): FoundVault =>
    plugins ? found : { ...found, files: found.files.filter((f) => !isPlugin(f.path)), folders: found.folders.filter((f) => !isPlugin(f)) };

  const look = async (part: Part, plugins: boolean, signal: AbortSignal): Promise<Comparison> => {
    const into = part.target === NEW ? part.created : part.target;
    if (into === ws.vault.id) await ws.saves.flush();
    const found = wanted(part.found, plugins);
    const text = `Comparing "${found.name}"`;
    return compare(found, into ? await api.files.list(into) : [], readFrom(into ?? ""), (done) => setBusy({ text, done, all: found.files.length }), signal);
  };

  const open = (file: File) =>
    work("Reading the file", async (signal) => {
      setParts([]);
      setIsDone(false);
      const found = vaultsIn(await openZip(file), file.name);
      if (!found.length) throw new Error("There are no files in this zip.");
      const taken = ws.vaults.map((v) => v.name);
      const next: Part[] = [];
      for (const one of found) {
        const part: Part = { found: one, target: NEW, name: freeName(one.name, taken), answer: "both", answers: {} };
        taken.push(part.name);
        next.push({ ...part, comparison: await look(part, withPlugins, signal) });
      }
      setParts(next);
    });

  const choose = (nr: number, target: string) => {
    const part: Part = { ...parts[nr], target, comparison: undefined, answers: {} };
    change(nr, part);
    if (target === LEAVE_OUT) return Promise.resolve();
    return work("Comparing", async (signal) => change(nr, { comparison: await look(part, withPlugins, signal) }));
  };

  const choosePlugins = (on: boolean) =>
    work("Comparing", async (signal) => {
      setWithPlugins(on);
      setParts((all) => all.map((p) => ({ ...p, comparison: undefined })));
      for (const [nr, part] of parts.entries()) if (part.target !== LEAVE_OUT) change(nr, { comparison: await look(part, on, signal) });
    });

  const run = () =>
    work("Importing", async (signal) => {
      for (const [nr, part] of parts.entries()) {
        if (part.target === LEAVE_OUT || part.outcome) continue;
        // It is missing after a stop: then what is there already counts as the same.
        const comparison = part.comparison ?? (await look(part, withPlugins, signal));
        const steps = stepsFor(comparison.files, answerFor(part));
        const text = `Importing "${part.found.name}"`;
        setBusy({ text, done: 0, all: steps.length });
        change(nr, { comparison: undefined });
        let into = part.target === NEW ? part.created : part.target;
        if (!into) change(nr, { created: (into = (await api.vaults.create(part.name)).id) });
        const outcome = await runImport(into, steps, comparison.folders, (done) => setBusy({ text, done, all: steps.length }), signal);
        change(nr, { outcome, comparison });
      }
      setIsDone(true);
    });

  const reset = () => {
    setParts([]);
    setError("");
    setIsDone(false);
  };

  return { parts, withPlugins, busy, error, isDone, change, open, choose, choosePlugins, run, reset, stop: () => stop.current?.abort() };
}
