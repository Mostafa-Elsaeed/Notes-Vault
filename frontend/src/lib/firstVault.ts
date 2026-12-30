import { api, ApiError, type VaultInfo } from "@/lib/api";
import { layoutKey, newLeaf } from "@/lib/tiles";

const WELCOME_NOTE = "Welcome.md";
const WELCOME = `# Welcome to Quanta

This is your new vault. Notes are stored in the server's database, one vault per user.

## Things to try
- Press **Alt + N** to create a note and **Alt + O** to jump between notes.
- Link notes with [[Second note]]: clicking an unresolved link creates the note.
- Press **Alt + P** for the command palette and **Alt + R** to read a note and **Alt + E** to edit it.
- Hold **Alt** to see all shortcuts.
- Add #tags, ==highlights== and tasks:
  - [ ] Write my first note
  - [x] Open this vault

> [!tip] Live preview
> Markdown syntax is hidden except on the line you are editing.
`;

/** Shows the welcome note instead of an empty tab when a vault is opened on this device for the first time. */
export function openWelcome(vaultId: string) {
  if (localStorage.getItem(layoutKey(vaultId))) return;
  const leaf = newLeaf(WELCOME_NOTE);
  localStorage.setItem(layoutKey(vaultId), JSON.stringify({ leaves: [leaf], activeId: leaf.id }));
}

/**
 * Loads the user's vaults, creating a first vault on first sign-in. Shared across calls so a double-run effect
 * (React strict mode) creates it once; if another tab won the race the 409 is answered by listing again.
 */
let creating: Promise<VaultInfo[]> | null = null;
export function loadVaults() {
  creating ??= (async () => {
    const vaults = await api.vaults.list();
    if (vaults.length > 0) return vaults;
    try {
      const vault = await api.vaults.create("My Vault");
      await api.files.write(vault.id, WELCOME_NOTE, WELCOME);
      openWelcome(vault.id);
      return [vault];
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) return api.vaults.list();
      throw e;
    }
  })().finally(() => {
    creating = null;
  });
  return creating;
}

/** The admin has no vault, and no other server was synced with: the choice between a new vault and a linked server is open. */
export async function startsEmpty() {
  if ((await api.vaults.list()).length > 0) return false;
  return !(await api.admin.peers()).links.some((link) => link.lastSyncOk);
}
