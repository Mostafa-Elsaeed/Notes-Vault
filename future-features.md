# Notes Vault: future features

Not built yet, in the suggested order. Each one gets its own milestone. When one is done, it moves to
[finished-features.md](finished-features.md).

1. **Live updates between devices.** *(Size: small to medium. Suggested during development.)* A note edited on the phone
   changes at once in a tab that is open on the computer, instead of "changed somewhere else, reload the page".
2. **Dynamic "supertag" objects and automatic views.** *(Size: large, one view at a time.)* Tags like `#book`, `#meeting`
   or `#project` add their own frontmatter fields (author, rating, status, due date) and unlock Kanban, calendar and
   gallery views across the vault. Everything stays plain Markdown.
3. **Voice-to-note and meeting transcription, 100% local.** *(Size: medium to large.)* Record from a phone or laptop. The
   audio is transcribed on the server (Whisper / faster-whisper) with optional speaker labels, then summarized into
   takeaways and `- [ ]` action items in today's note, with the original audio linked.
4. **Web clipper as a browser extension.** *(Size: medium.)* Clip the page you are looking at, also when it needs a
   sign-in or scripts.
5. **Per-file and per-folder permissions.** *(Size: large.)* Give other users on the server *Viewer* (read-only) or
   *Editor* (read/write) access to single notes or folders, while personal folders stay private.
6. **Split-screen "research and cite" browser.** *(Size: medium to large.)* Open a clipped page or PDF next to a note.
   Highlighting a passage drops it into the note as a blockquote that links back to the exact paragraph or page.
7. **Encrypted locked folders.** *(Size: medium to large.)* Folders protected by a passphrase. Their files are encrypted at
   rest and unlocked for the current session only, and they are always left out of search, AI context and public sharing.
8. **Tablet-ready whiteboard with palm rejection.** *(Size: very large.)* An infinite canvas for a stylus (Apple Pencil,
   S-Pen). The pen draws, finger touches only pan and zoom, and accidental palm marks are ignored.
9. **AI-aware infinite canvas ("read the whole board").** *(Size: large. Needs the whiteboard.)* Select cards, PDFs, linked
   notes and drawings on the whiteboard and ask the AI to analyse them together. It can spot connections, find gaps, or
   turn a brainstorm into a structured Markdown document.
