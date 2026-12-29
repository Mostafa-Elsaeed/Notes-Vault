// A reminder opens the app at the note it is about: "/?vault=…&note=…".

let wanted: string | null = null;

export const addressOf = (vaultId: string, path: string) => `/?${new URLSearchParams({ vault: vaultId, note: path })}`;

/** Read once, when the app starts. @param choose Gets the vault from the address, when there is one. */
export function readAddress(choose: (vaultId: string) => void) {
  const params = new URLSearchParams(location.search);
  const vault = params.get("vault");
  if (!vault) return;
  choose(vault);
  wanted = params.get("note");
  // Reloading later should not open it again.
  history.replaceState(null, "", location.pathname);
}

/** The note from the address, the first time it is asked for. */
export function takeWanted() {
  const path = wanted;
  wanted = null;
  return path;
}
