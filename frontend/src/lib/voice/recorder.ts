import { type Backup, holdBackup, removeBackup, saveBackup } from "./backup";
import { finishWebM } from "./webm";

// Records from the microphone. There is one microphone, so there is one recorder; it goes on while notes are opened.

export interface Recording {
  id: string;
  sound: Blob;
  startedAt: number;
  length: number;
}

export type RecorderState = { status: "off" } | { status: "starting" } | { status: "recording" | "paused"; startedAt: number };

const TYPES = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];
/** Speech stays clear at this rate, and an hour takes 14 MB. */
const BITS_PER_SECOND = 32_000;
const PART_MS = 4_000;

const OFF: RecorderState = { status: "off" };
let state: RecorderState = OFF;
let stopNow: (() => Promise<Recording | null>) | null = null;
let recorder: MediaRecorder | null = null;
let meter: AnalyserNode | null = null;
let recorded = 0;
let runningSince: number | null = null;
const listeners = new Set<() => void>();

function set(next: RecorderState) {
  state = next;
  for (const fn of listeners) fn();
}

export const recorderState = () => state;
export const recorderOff = () => OFF;
export const subscribeRecorder = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

/** Milliseconds, without pauses. */
export const recordedLength = () => recorded + (runningSince === null ? 0 : Date.now() - runningSince);

/** How loud it is now, from 0 to 1. */
export function loudness() {
  if (!meter) return 0;
  const wave = new Float32Array(meter.fftSize);
  meter.getFloatTimeDomainData(wave);
  return Math.min(1, Math.sqrt(wave.reduce((sum, x) => sum + x * x, 0) / wave.length) * 6);
}

export function describeMicrophoneError(error: unknown) {
  const name = (error as DOMException).name;
  if (name === "NotAllowedError") return "The browser does not allow this page to use the microphone. Allow it in the address bar's site settings.";
  if (name === "NotFoundError") return "No microphone was found.";
  if (name === "NotReadableError") return "The microphone is in use by another app.";
  return (error as Error).message;
}

/** @param onEnd Called when the recording ends by itself: the microphone was unplugged, or taken by a phone call. */
export async function startRecording(vaultId: string, onEnd: () => void) {
  if (state.status !== "off") return;
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
    throw new Error(
      window.isSecureContext ? "This browser cannot record sound." : "Browsers only allow the microphone on a secure address. Open Notes Vault with https://.",
    );
  }
  set({ status: "starting" });
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true, autoGainControl: true } });
  } catch (error) {
    set(OFF);
    throw error;
  }

  const type = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
  const media = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: BITS_PER_SECOND });
  const startedAt = Date.now();
  const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");
  const parts: Blob[] = [];
  recorded = 0;
  runningSince = null;

  // One after the other, so the parts stay in order. Without a database (private windows) the recording is only in memory.
  let backups: Promise<unknown> = Promise.resolve();
  holdBackup(id);
  const backup = (data: Blob) => {
    const info: Backup = { id, vaultId, type: media.mimeType, startedAt, length: recordedLength() };
    backups = backups.then(async () => saveBackup(info, await data.arrayBuffer())).catch(() => {});
  };

  media.ondataavailable = (e) => {
    if (!e.data.size) return;
    parts.push(e.data);
    backup(e.data);
  };

  const context = new AudioContext();
  meter = context.createAnalyser();
  context.createMediaStreamSource(stream).connect(meter);

  // A phone that turns its screen off also turns the microphone off.
  let lock: WakeLockSentinel | null = null;
  const stayAwake = () => {
    if (document.visibilityState === "visible") navigator.wakeLock?.request("screen").then((l) => (lock = l), () => {});
  };
  stayAwake();
  document.addEventListener("visibilitychange", stayAwake);
  const warn = (e: BeforeUnloadEvent) => e.preventDefault();
  window.addEventListener("beforeunload", warn);

  const ended = new Promise<void>((resolve) => (media.onstop = () => resolve()));
  stopNow = async () => {
    stopNow = null;
    if (runningSince !== null) recorded += Date.now() - runningSince;
    runningSince = null;
    if (media.state !== "inactive") media.stop();
    await ended;
    for (const track of stream.getTracks()) track.stop();
    void context.close();
    meter = null;
    recorder = null;
    document.removeEventListener("visibilitychange", stayAwake);
    window.removeEventListener("beforeunload", warn);
    void lock?.release();
    await backups;
    const length = recorded;
    set(OFF);
    if (!parts.length) return null;
    const sound = new Blob(parts, { type: media.mimeType });
    return { id, sound: await finish(sound, length), startedAt, length };
  };
  stream.getAudioTracks()[0].onended = onEnd;

  recorder = media;
  media.start(PART_MS);
  runningSince = Date.now();
  set({ status: "recording", startedAt });
}

export const finish = (sound: Blob, length: number) => (sound.type.includes("webm") ? finishWebM(sound, length) : Promise.resolve(sound));

export function togglePause() {
  if (!recorder || state.status === "off" || state.status === "starting") return;
  if (state.status === "recording") {
    recorder.pause();
    recorded = recordedLength();
    runningSince = null;
    set({ ...state, status: "paused" });
  } else {
    recorder.resume();
    runningSince = Date.now();
    set({ ...state, status: "recording" });
  }
}

/** Null when nothing was recorded, or when it has been stopped already. */
export const stopRecording = async () => (await stopNow?.()) ?? null;

export const forgetRecording = (id: string) => removeBackup(id).catch(() => {});
