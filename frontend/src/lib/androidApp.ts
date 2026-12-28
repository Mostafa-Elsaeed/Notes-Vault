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

/** Runs `found` when this is the Android app, which says so a moment after the page has loaded. */
export function whenInAndroidApp(found: () => void) {
  if ("quantaApp" in window) found();
  return subscribe(found);
}

const read = () => (window as { quantaApp?: { fingerprint?: FingerprintState } }).quantaApp?.fingerprint ?? "none";

/** "none" in a browser, too. */
export const useFingerprint = (): FingerprintState => useSyncExternalStore(subscribe, read, () => "none");

/** The app asks for the password and the finger, and then announces the new state. */
export function setFingerprint(on: boolean, email: string) {
  if (read() !== "none") window.prompt(`quanta-app:fingerprint-${on ? "on" : "off"}`, email);
}
