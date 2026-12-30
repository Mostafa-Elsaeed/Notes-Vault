"use client";

// Voice notes: recording, choosing where the text goes, and following the recordings that become text.

import { AudioLines, Check, CircleAlert, LoaderCircle, Pause, Play, RotateCcw, Square, Trash2, X, TOOL_ICONS } from "@/components/ui/appIcons";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Select } from "@/components/ui/Select";
import { api, type VoiceJob } from "@/lib/api";
import { useAiStatus } from "@/lib/ai";
import { updateSettings, useSettings, type VoiceSettings, type VoiceTarget } from "@/lib/settings";
import { type Backup, findBackups, holdBackup, readBackup, removeBackup } from "@/lib/voice/backup";
import { convertToWav, serverCanRead } from "@/lib/voice/convert";
import { addJob, cancelJob, followJobs, refreshVoiceStatus, retryJob, useVoiceJobs, useVoiceStatus } from "@/lib/voice/jobs";
import { refreshFeatures } from "@/lib/features";
import { periodNotes, PERIODS } from "@/lib/periodNotes";
import { ensurePeriodNote } from "@/lib/templates";
import { editNote, readSettings } from "@/lib/vault/edit";
import { append, besideRecording, canHoldText, clock, recordingName, RECORDINGS, removePlaceholder, soundExtension, waitingLine } from "@/lib/voice/notes";
import {
  describeMicrophoneError,
  finish,
  forgetRecording,
  loudness,
  recordedLength,
  recorderOff,
  recorderState,
  type Recording,
  startRecording,
  stopRecording,
  subscribeRecorder,
  togglePause,
} from "@/lib/voice/recorder";
import { basename, stem } from "@/lib/vault/paths";
import { formatBytes, useLoad } from "./AdminSettings";
import { Setting, Toggle } from "./ui";
import { useWorkspace, type Workspace } from "./WorkspaceContext";

const LANGUAGES: [string, string][] = [
  ["ar", "Arabic"],
  ["zh", "Chinese"],
  ["cs", "Czech"],
  ["da", "Danish"],
  ["nl", "Dutch"],
  ["en", "English"],
  ["fi", "Finnish"],
  ["fr", "French"],
  ["de", "German"],
  ["el", "Greek"],
  ["he", "Hebrew"],
  ["hi", "Hindi"],
  ["hu", "Hungarian"],
  ["id", "Indonesian"],
  ["it", "Italian"],
  ["ja", "Japanese"],
  ["ko", "Korean"],
  ["no", "Norwegian"],
  ["fa", "Persian"],
  ["pl", "Polish"],
  ["pt", "Portuguese"],
  ["ro", "Romanian"],
  ["ru", "Russian"],
  ["es", "Spanish"],
  ["sv", "Swedish"],
  ["tr", "Turkish"],
  ["uk", "Ukrainian"],
  ["ur", "Urdu"],
  ["vi", "Vietnamese"],
];

const formatLength = (ms: number) => {
  const s = Math.floor(ms / 1000);
  const minutes = `${String(Math.floor(s / 60) % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  return s >= 3600 ? `${Math.floor(s / 3600)}:${minutes}` : minutes;
};

// ---------- what waits for the user's choice ----------

/** A new recording, or a sound file that is in the vault already. */
type Pending = { kind: "recording"; recording: Recording } | { kind: "file"; path: string };

let pending: Pending | null = null;
const listeners = new Set<() => void>();
const setPending = (next: Pending | null) => {
  pending = next;
  for (const fn of listeners) fn();
};
const subscribePending = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
const usePending = () => useSyncExternalStore(subscribePending, () => pending, () => null);
const useRecorder = () => useSyncExternalStore(subscribeRecorder, recorderState, recorderOff);

export const transcribeFile = (path: string) => setPending({ kind: "file", path });

async function endRecording() {
  const recording = await stopRecording();
  if (recording) setPending({ kind: "recording", recording });
}

export async function toggleRecording(ws: Pick<Workspace, "vault" | "notice">) {
  if (recorderState().status !== "off") return endRecording();
  if (pending) return ws.notice("Save or delete the last recording first.");
  try {
    await startRecording(ws.vault.id, () => void endRecording());
  } catch (error) {
    ws.notice(describeMicrophoneError(error));
  }
}

// ---------- saving ----------

async function chooseNote(ws: Workspace, target: VoiceTarget, audio: string, open: string | null) {
  const { vault } = ws;
  if (target === "open" && canHoldText(vault, open)) return open;
  if (target === "new") return besideRecording(audio);
  return periodNotes(vault, await readSettings(vault, PERIODS.day.settings), "day")(new Date());
}

/** Saves the recording, marks its place in the note, and asks the server for the text. */
async function save(ws: Workspace, item: Pending, options: VoiceSettings, open: string | null, onStep: (step: string) => void) {
  const { vault, saves } = ws;
  let audio: string;
  if (item.kind === "file") audio = item.path;
  else {
    onStep("Saving the recording…");
    const { sound, startedAt } = item.recording;
    const file = new File([sound], `${recordingName(startedAt)}.${soundExtension(sound.type)}`);
    audio = (await vault.upload(RECORDINGS, file)).path;
    // Safe on the server now, also when something goes wrong with the rest.
    await forgetRecording(item.recording.id);
    setPending({ kind: "file", path: audio });
  }

  let note = await chooseNote(ws, options.target, audio, open);
  if (vault.lockOf(audio) !== null || vault.lockOf(note) !== null) {
    throw new Error("Files in locked folders are never sent to be transcribed. Choose another note, or move the recording.");
  }

  const id = crypto.randomUUID?.() ?? "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (+c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (+c / 4)))).toString(16));
  const bytes = await vault.readBytes(audio);
  const converted = !serverCanRead(bytes);
  if (converted) {
    onStep("Preparing the sound…");
    const wav = await convertToWav(bytes);
    onStep("Uploading…");
    await api.voice.sendConverted(id, wav);
  }

  onStep("Writing the note…");
  const time = item.kind === "recording" ? ` ${clock(new Date(item.recording.startedAt))}` : `: ${stem(audio)}`;
  if (!vault.exists(note)) {
    if (options.target === "new") await vault.create(note, "");
    else {
      await saves.flush();
      note = await ensurePeriodNote(vault, "day", new Date());
    }
  }
  await editNote(vault, saves, note, (text) => append(text, `## Recording${time}\n\n![[${vault.linkText(audio, note)}]]\n\n${waitingLine(id)}`));
  try {
    await addJob(vault.id, { id, audioPath: audio, notePath: note, language: options.language, speakers: options.speakers, summarize: options.summarize, converted });
  } catch (error) {
    await editNote(vault, saves, note, (text) => removePlaceholder(text, id));
    throw error;
  }
  return note;
}

// ---------- the panel ----------

export function VoiceRibbonButton() {
  const ws = useWorkspace();
  const on = useRecorder().status !== "off";
  if (!useVoiceStatus()?.enabled) return null;
  const label = on ? "Stop recording" : "Record a voice note";
  return (
    <button className={`clickable-icon side-dock-ribbon-action${on ? " is-recording" : ""}`} aria-label={label} title={label} onClick={() => void toggleRecording(ws)}>
      {on ? <Square size={18} /> : <TOOL_ICONS.voice size={18} />}
    </button>
  );
}

export function VoicePanel() {
  const ws = useWorkspace();
  const { vault, saves, notice } = ws;
  const recorder = useRecorder();
  const waiting = usePending();
  const jobs = useVoiceJobs();
  const [lost, setLost] = useState<Backup[]>([]);

  const loaded = vault.loaded;
  useEffect(() => {
    if (!loaded) return;
    refreshVoiceStatus().catch(() => {});
    findBackups(vault.id).then(setLost, () => {});
    return followJobs(vault, saves, notice);
  }, [loaded, vault, saves, notice]);

  if (recorder.status === "off" && !waiting && !jobs.length && !lost.length) return null;
  return (
    <div className="voice-panel" role="region" aria-label="Voice notes">
      {recorder.status !== "off" && <RecorderBar paused={recorder.status === "paused"} starting={recorder.status === "starting"} />}
      {waiting && <SaveCard key={waiting.kind === "file" ? "file" : waiting.recording.id} item={waiting} />}
      {recorder.status === "off" &&
        !waiting &&
        lost.map((b) => <LostRecording key={b.id} backup={b} onDone={() => setLost((all) => all.filter((x) => x.id !== b.id))} />)}
      {jobs.map((job) => (
        <JobRow key={job.id} job={job} />
      ))}
    </div>
  );
}

function RecorderBar({ paused, starting }: { paused: boolean; starting: boolean }) {
  const [length, setLength] = useState(0);
  const level = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const timer = setInterval(() => {
      setLength(recordedLength());
      level.current?.style.setProperty("--level", String(paused ? 0 : loudness()));
    }, 100);
    return () => clearInterval(timer);
  }, [paused]);
  return (
    <div className="voice-row voice-recorder">
      <span className={`voice-dot${paused ? " is-paused" : ""}`} />
      <span className="voice-time" role="timer">
        {starting ? "Allow the microphone…" : formatLength(length)}
      </span>
      <span className="voice-level" ref={level} aria-hidden="true" />
      {!starting && (
        <>
          <button className="clickable-icon" aria-label={paused ? "Continue recording" : "Pause recording"} onClick={togglePause}>
            {paused ? <Play size={18} /> : <Pause size={18} />}
          </button>
          <button className="mod-cta voice-stop" onClick={() => void endRecording()}>
            <Square size={14} /> Stop
          </button>
        </>
      )}
    </div>
  );
}

function SaveCard({ item }: { item: Pending }) {
  const ws = useWorkspace();
  const { voice } = useSettings();
  const ai = useAiStatus();
  const open = canHoldText(ws.vault, ws.activeLeaf.path) ? ws.activeLeaf.path : null;
  const target = voice.target === "open" && !open ? "today" : voice.target;
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const change = (patch: Partial<VoiceSettings>) => updateSettings({ voice: { ...voice, ...patch } });

  const submit = async () => {
    setError(null);
    setStep("Saving…");
    try {
      const note = await save(ws, item, { ...voice, target, summarize: voice.summarize && !!ai?.available }, open, setStep);
      setPending(null);
      ws.openFile(note);
    } catch (e) {
      setError((e as Error).message);
      setStep(null);
    }
  };

  const discard = async () => {
    if (item.kind === "recording") {
      if (!(await ws.askConfirm("Delete recording", "The recording has not been saved yet. Delete it?"))) return;
      await forgetRecording(item.recording.id);
    }
    setPending(null);
  };

  return (
    <div className="voice-card">
      <div className="voice-card-title">
        <AudioLines size={16} />
        <span>{item.kind === "file" ? `Transcribe "${basename(item.path)}"` : `Recording, ${formatLength(item.recording.length)}`}</span>
      </div>
      <label className="voice-field">
        <span>Put the text in</span>
        <Select
          aria-label="Put the text in"
          value={target}
          disabled={!!step}
          options={[
            { value: "today", label: "Today's note" },
            ...(open ? [{ value: "open" as const, label: `Open note: ${stem(open)}` }] : []),
            { value: "new", label: "New note" },
          ]}
          onChange={(to) => change({ target: to })}
        />
      </label>
      <label className="voice-field">
        <span>Language</span>
        <Select
          aria-label="Language"
          value={voice.language}
          disabled={!!step}
          options={[{ value: "", label: "Detect" }, ...LANGUAGES.map(([id, name]) => ({ value: id as string, label: name }))]}
          onChange={(language) => change({ language })}
        />
      </label>
      <div className="voice-field">
        <span>Label the speakers</span>
        <Toggle value={voice.speakers} onChange={(speakers) => change({ speakers })} />
      </div>
      {ai?.available ? (
        <div className="voice-field">
          <span>
            Takeaways and action items
            <small>The text, not the sound, goes to {ai.model}.</small>
          </span>
          <Toggle value={voice.summarize} onChange={(summarize) => change({ summarize })} />
        </div>
      ) : (
        ai?.mode !== "off" && <p className="voice-hint">Set up AI in the settings to get takeaways and action items, too.</p>
      )}
      {error && <p className="setting-error">{error}</p>}
      <div className="voice-actions">
        <button onClick={() => void discard()} disabled={!!step}>
          {item.kind === "file" ? "Cancel" : "Delete"}
        </button>
        <button className="mod-cta" onClick={() => void submit()} disabled={!!step}>
          {step ?? (item.kind === "file" ? "Transcribe" : "Save")}
        </button>
      </div>
    </div>
  );
}

function LostRecording({ backup, onDone }: { backup: Backup; onDone: () => void }) {
  const ws = useWorkspace();
  const at = new Date(backup.startedAt);
  const restore = async () => {
    try {
      holdBackup(backup.id);
      const sound = await finish(await readBackup(backup), backup.length);
      setPending({ kind: "recording", recording: { id: backup.id, sound, startedAt: backup.startedAt, length: backup.length } });
      onDone();
    } catch (e) {
      ws.notice((e as Error).message);
    }
  };
  const remove = async () => {
    if (!(await ws.askConfirm("Delete recording", `Delete the recording of ${at.toLocaleString()}? It was never saved.`))) return;
    await removeBackup(backup.id);
    onDone();
  };
  return (
    <div className="voice-row">
      <CircleAlert size={18} className="voice-icon is-warning" />
      <span className="voice-text">
        Unsaved recording
        <small>
          {at.toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}, {formatLength(backup.length)}
        </small>
      </span>
      <button className="clickable-icon" aria-label="Delete unsaved recording" onClick={() => void remove()}>
        <Trash2 size={16} />
      </button>
      <button className="mod-cta" onClick={() => void restore()}>
        Restore
      </button>
    </div>
  );
}

const STAGES: Record<VoiceJob["status"], string> = {
  queued: "Waiting…",
  downloading: "Downloading the speech model",
  transcribing: "Transcribing",
  summarizing: "Summarizing…",
  ready: "Done",
  failed: "Not transcribed",
};

function JobRow({ job }: { job: VoiceJob }) {
  const ws = useWorkspace();
  const [busy, setBusy] = useState(false);
  const failed = job.status === "failed";
  const percent = job.status === "downloading" || job.status === "transcribing" ? ` ${job.progress}%` : "";
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await work();
    } catch (e) {
      ws.notice((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <div className="voice-row">
      {failed ? (
        <CircleAlert size={18} className="voice-icon is-warning" />
      ) : job.status === "ready" ? (
        <Check size={18} className="voice-icon" />
      ) : (
        <LoaderCircle size={18} className="voice-icon is-spinning" />
      )}
      <button className="voice-text" onClick={() => ws.openFile(job.notePath)}>
        {stem(job.audioPath)}
        <small>{failed && job.message ? job.message : STAGES[job.status] + percent}</small>
      </button>
      {failed && (
        <button className="clickable-icon" aria-label="Try again" title="Try again" disabled={busy} onClick={() => void run(() => retryJob(job.id))}>
          <RotateCcw size={16} />
        </button>
      )}
      <button
        className="clickable-icon"
        aria-label={failed ? "Remove from list" : "Stop transcribing"}
        title={failed ? "Remove from list" : "Stop transcribing"}
        disabled={busy}
        onClick={() => void run(() => cancelJob(ws.vault, ws.saves, job))}
      >
        <X size={16} />
      </button>
    </div>
  );
}

// ---------- a sound file in a tab ----------

export function SoundView({ path }: { path: string }) {
  const { vault } = useWorkspace();
  const enabled = useVoiceStatus()?.enabled;
  return (
    <div className="sound-view">
      <audio controls preload="metadata" src={vault.fileUrl(path)} title={basename(path)} />
      {enabled && vault.lockOf(path) === null && (
        <button className="mod-cta" onClick={() => transcribeFile(path)}>
          Transcribe…
        </button>
      )}
    </div>
  );
}

// ---------- admin ----------

export function AdminVoiceSettings() {
  const ws = useWorkspace();
  const { data, error, reload } = useLoad(useCallback(() => api.admin.voice.get(), []));
  const save = async (patch: { enabled?: boolean; model?: string }) => {
    if (!data) return;
    try {
      await api.admin.voice.save({ enabled: data.enabled, model: data.model, ...patch });
      await Promise.all([refreshVoiceStatus(), refreshFeatures()]);
    } catch (e) {
      ws.notice((e as Error).message);
    }
    reload();
  };
  const model = data?.models.find((m) => m.id === data.model);
  return (
    <>
      <h2>Voice notes</h2>
      <p className="setting-item-description">
        Recordings are turned into text on this server. The sound is never sent to anyone else. One recording is worked on at a time, with low priority.
      </p>
      {error && <p className="setting-error">{error}</p>}
      {data && (
        <>
          <Setting name="Voice notes" description="Let users record voice notes and transcribe sound files.">
            <Toggle value={data.enabled} onChange={(enabled) => save({ enabled })} />
          </Setting>
          <Setting name="Speech model" description={model?.description}>
            <Select aria-label="Speech model" value={data.model} options={data.models.map((m) => ({ value: m.id, label: m.name, note: formatBytes(m.bytes) }))} onChange={(id) => save({ model: id })} />
          </Setting>
          {model && !model.downloaded && (
            <p className="setting-item-description">
              This model is downloaded once, with the first recording, from huggingface.co and github.com ({formatBytes(model.bytes)}).
            </p>
          )}
        </>
      )}
    </>
  );
}
