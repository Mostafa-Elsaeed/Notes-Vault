import { useSyncExternalStore } from "react";

// The Android app shows these pages in a WebView. It sets `window.quantaApp`, and announces changes with an event. The other
// way goes through `prompt`, which the app answers itself, and only for pages of its server.

/** "none" is a device without a sensor, "notSetUp" one where no fingerprint was added yet. */
export type FingerprintState = "on" | "off" | "notSetUp" | "none";

const EVENT = "quanta:app";

function subscribe(changed: () => void) {
  window.addEventListener(EVENT, changed);
  return () => window.removeEventListener(EVENT, changed);
}

interface AppState {
  fingerprint?: FingerprintState;
  /** Missing in versions of the app that have no reminders yet. */
  reminders?: "on" | "off";
}
const app = () => (window as { quantaApp?: AppState }).quantaApp;
const read = () => app()?.fingerprint ?? "none";

/** "none" in a browser, too. */
export const useFingerprint = (): FingerprintState => useSyncExternalStore(subscribe, read, () => "none");

/** The app asks for the password and the finger, and then announces the new state. */
export function setFingerprint(on: boolean, email: string) {
  if (read() !== "none") window.prompt(`quanta-app:fingerprint-${on ? "on" : "off"}`, email);
}

/** Google does not let people sign in inside of an app. */
export const isAndroidApp = () => !!app();

/** Null in a browser. "old" is a version of the app without reminders. */
export const appReminders = () => (app() ? (app()!.reminders ?? "old") : null);
export const onAppChange = subscribe;
/** The app asks for the permission, and then announces the new state. It gets the reminders from the server by itself, and "changed" says that there are new ones. */
export const tellAppReminders = (what: "on" | "off" | "changed" | "test") => void window.prompt(`quanta-app:reminders-${what}`, "");
