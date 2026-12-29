// Whether this device shows reminders, and turning that on. A browser signs up with the service of its maker and gives the
// server the address; the Android app does it in its own way.

import { appReminders, onAppChange, tellAppReminders } from "./androidApp";
import { api } from "./api";
import { createStore } from "./store";

export type PushState =
  | "on"
  | "off"
  /** The user said no to the browser, and only they can change that, in its settings. */
  | "blocked"
  /** Browsers only allow it over HTTPS. */
  | "insecure"
  /** On an iPhone or iPad, only for apps on the home screen. */
  | "install"
  | "oldApp"
  | "none";

/** Whose reminders this browser gets. Someone else can sign in later. */
const KEY = "notesvault.reminders";
const store = createStore<PushState | null>(null);
export const usePushState = store.use;
export const usesPush = () => store.get() === "on";

const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
const registration = async () => (await navigator.serviceWorker.getRegistration("/")) ?? navigator.serviceWorker.register("/sw.js");
const subscription = async () => (await navigator.serviceWorker.getRegistration("/"))?.pushManager.getSubscription() ?? null;

async function find(): Promise<PushState> {
  const inApp = appReminders();
  if (inApp) return inApp === "old" ? "oldApp" : inApp;
  if (!window.isSecureContext) return "insecure";
  if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window)) return isApple() ? "install" : "none";
  if (Notification.permission === "denied") return "blocked";
  return Notification.permission === "granted" && (await subscription()) ? "on" : "off";
}

const refresh = async () => store.set(await find().catch(() => "none" as const));

/** Bytes of a key that is written in base64url. */
const bytesOf = (key: string) => Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/** Has to follow a press: browsers do not ask otherwise. */
export async function turnOn(user: string) {
  if (appReminders()) return tellAppReminders("on");
  if ((await Notification.requestPermission()) !== "granted") return refresh();
  const { publicKey } = await api.reminders.push();
  await registration();
  const { pushManager } = await navigator.serviceWorker.ready;
  const options = { userVisibleOnly: true, applicationServerKey: bytesOf(publicKey) };
  const device = await pushManager.subscribe(options).catch(async (error: Error) => {
    // Signed up with another key, such as that of the server before it was set up again.
    const old = await pushManager.getSubscription();
    if (!old) throw new Error(`The browser could not sign up for reminders: ${error.message}`);
    await old.unsubscribe();
    return pushManager.subscribe(options);
  });
  await api.reminders.addDevice(device.toJSON());
  localStorage.setItem(KEY, user);
  await refresh();
}

export async function turnOff() {
  if (appReminders()) return tellAppReminders("off");
  const device = await subscription();
  localStorage.removeItem(KEY);
  if (device) {
    // The address stops working with this, so nothing is lost when the server cannot be told.
    await device.unsubscribe();
    await api.reminders.removeDevice(device.endpoint).catch(() => {});
  }
  await refresh();
}

export async function sendTest() {
  if (appReminders()) return tellAppReminders("test");
  const device = await subscription();
  if (device) await api.reminders.test(device.endpoint);
}

/** At the start: finds out the state, and tells the server the address again, which browsers change at times. @returns A function that stops following the state. */
export function startPush(user: string) {
  void (async () => {
    await refresh();
    if (store.get() !== "on" || appReminders()) return;
    const device = await subscription();
    if (localStorage.getItem(KEY) !== user) await turnOff();
    else if (device) await api.reminders.addDevice(device.toJSON()).catch(() => {});
  })();
  return onAppChange(() => void refresh());
}
