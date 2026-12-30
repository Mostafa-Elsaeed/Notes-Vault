# Quanta: future features

Not built yet, in the suggested order. Each one gets its own milestone. When one is done, it moves to
[finished-features.md](finished-features.md).

1. **Export and import vaults, in Settings → Account.** *(Size: medium. Export of one vault as a zip is there.)*
   - Export one, some or all vaults in one zip file, with their settings, templates, pictures and locked folders (still encrypted).
   - Import such a file, or the zip of an Obsidian vault. First it only looks, and shows for each vault what is new, the same, and different.
   - When a vault with that name is there: import it as a new vault ("Notes 2", the usual choice), or merge it into the one that is there.
   - When merging, for files that differ: keep both (the imported one as "Name (imported)", the usual choice), keep mine, take the imported one,
     or choose for each file. What is replaced stays in the version history. Nothing is ever deleted by an import.
   - Names that only differ in capitals, unsafe paths in the zip, too large files, and an import that stops halfway need an answer, too.
2. **A command prompt as quick as Raycast's.** *(Size: medium. Asked for after reading Raycast's manual.)*
   - It learns: what was chosen for the same letters, often and lately, comes first. An empty prompt shows favourites, then what was used last, and not all commands.
   - Favourites (pin, and arrange with the keyboard) and aliases: a few letters of your own for a command, a file, a list or a layout.
   - An action panel on Ctrl + K for everything that is selected, with a search and the key of each action, and a second action on Ctrl + Enter. Tab stays.
   - Saved layouts of tiles: arrange once, "Save this layout as Work", and later type its name. Also left half, thirds and an exact size.
   - A preview of the selected note or task beside the list, on wide screens.
   - Undo in the message after something was ticked, moved, changed or deleted.
   - Templates, sharing and moving choose inside the prompt instead of in a window. The arrow up brings back what was typed before.
   - The calculator also knows dates and units: `days until 31 Mar`, `monday in 3 weeks`, `10 ft in m`.
3. **Formulas about tables in other notes.** *(Size: medium.)* `=[Note1].[Cards]!C5` uses a cell of a table in another note. The list
   offers the notes and their tables, the results follow when the other note changes, and the formulas when it is renamed or moved.
   What comes from a locked note, or from a note that is not public, must not show on a public page.
4. **One calendar for everything: Google and Outlook.** *(Size: large.)* Connect Google Calendar and Outlook, so that their events and the
   dates of your notes are in one calendar in Quanta.
5. **AI-aware infinite canvas ("read the whole board").** *(Size: large. The whiteboard it needs is there.)* Select cards, PDFs, linked
   notes and drawings on the whiteboard and ask the AI to analyse them together. It can spot connections, find gaps, or
   turn a brainstorm into a structured Markdown document.
