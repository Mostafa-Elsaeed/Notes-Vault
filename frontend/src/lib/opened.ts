// A reminder opens the app at the note it is about: "/?vault=…&note=…". Whoever comes back from Google or Microsoft gets a page of the settings: "/?settings=calendars".

let wanted: string | null = null;
let wantedSettings: string | null = null;

export const SETTINGS_ADDRESS = "/?settings=calendars";
export const addressOf = (vaultId: string, path: string) => `/?${new URLSearchParams({ vault: vaultId, note: path })}`;

/** Read once, when the app starts. @param choose Gets the vault from the address, when there is one. */
export function readAddress(choose: (vaultId: string) => void) {
  const params = new URLSearchParams(location.search);
  const [vault, settings] = [params.get("vault"), params.get("settings")];
  if (!vault && !settings) return;
  if (vault) choose(vault);
  wanted = params.get("note");
  wantedSettings = settings;
  // Reloading later should not open it again.
  history.replaceState(null, "", location.pathname);
}

/** Whether the settings of the calendars were asked for, the first time it is asked. */
export function takeWantedCalendars() {
  const is = wantedSettings === "calendars";
  wantedSettings = null;
  return is;
}

/** The note from the address, the first time it is asked for. */
export function takeWanted() {
  const path = wanted;
  wanted = null;
  return path;
}
