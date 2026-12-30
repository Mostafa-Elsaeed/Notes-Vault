import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "./api";
import { followPreferences } from "./preferences";
import { getSettings, updateSettings } from "./settings";

const server: Record<string, unknown> = {};
let isOffline = false;
const pages: { stop: () => void }[] = [];
const open = async (user = "a") => {
  const page = followPreferences(user);
  pages.push(page);
  await page.load();
  return page;
};
const sent = () => vi.advanceTimersByTimeAsync(1000);

beforeEach(() => {
  vi.useFakeTimers();
  const stored = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v) });
  for (const name of Object.keys(server)) delete server[name];
  isOffline = false;
  updateSettings({ ownIcons: undefined, shortcuts: undefined, tools: undefined, chatPlace: "right", theme: "dark" });
  const reach = () => isOffline && Promise.reject(new Error("offline"));
  vi.spyOn(api.preferences, "get").mockImplementation(async () => (await reach(), structuredClone(server)));
  vi.spyOn(api.preferences, "set").mockImplementation(async (name, value) => {
    await reach();
    server[name] = value;
  });
});
afterEach(() => {
  pages.splice(0).forEach((p) => p.stop());
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("takes what this device had to the server the first time", async () => {
  updateSettings({ ownIcons: { search: "star" } });
  await open();
  expect(server).toEqual({ ownIcons: { search: "star" } });
});

it("gets what was chosen on another device, and leaves the theme", async () => {
  updateSettings({ ownIcons: { search: "star" }, theme: "light" });
  server.ownIcons = { search: "moon" };
  await open();
  expect([getSettings().ownIcons, getSettings().theme]).toEqual([{ search: "moon" }, "light"]);
  await sent();
  expect(api.preferences.set).not.toHaveBeenCalled();
});

it("sends changes, and also that something is as usual again", async () => {
  await open();
  updateSettings({ shortcuts: { "app:x": ["Alt+J"] }, chatPlace: "left" });
  await sent();
  expect(server).toEqual({ shortcuts: { "app:x": ["Alt+J"] }, chatPlace: "left" });
  updateSettings({ shortcuts: undefined, chatPlace: "right" });
  await sent();
  expect(server).toEqual({ shortcuts: null, chatPlace: null });
  updateSettings({ theme: "light" });
  await sent();
  expect(api.preferences.set).toHaveBeenCalledTimes(4);
});

it("keeps a change that was made without a network", async () => {
  const page = await open();
  isOffline = true;
  updateSettings({ ownIcons: { search: "star" } });
  await sent();
  server.ownIcons = { search: "moon" };
  isOffline = false;
  await page.load();
  expect([server.ownIcons, getSettings().ownIcons]).toEqual([{ search: "star" }, { search: "star" }]);
});

it("does not give the settings of one user to the next", async () => {
  (await open("a")).stop();
  updateSettings({ ownIcons: { search: "star" } });
  await open("b");
  expect([server.ownIcons, getSettings().ownIcons]).toEqual([undefined, undefined]);
});
