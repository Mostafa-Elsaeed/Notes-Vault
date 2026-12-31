# Quanta: future features

Not built yet, in the order they will be done: what is wrong first, new features last. Each one gets its own milestone. When one is done,
it moves to [finished-features.md](finished-features.md).

## First: fixes

1. **Known bugs.** *(Size: medium.)*
   - A folder that is renamed outside the app loses its icon.
   - The favourite of a task list does not follow when the list is renamed, and neither does the daily note setting when a plugin renames its template.
   - Two tiles with Tasks, or with Habits, always show the same view.
   - Ticked notes that repeat are never shown under "Done".
   - Notices can cover the top of the task pane.
   - The undo history of a note is gone after it is renamed.
   - A link with another text (`\|`) inside a table is not recognised, and cards of a board are not shown as backlinks.
   - Bringing back a deleted note does not bring back its history or its public link.
   - Undoing what the agent did leaves an empty new folder.
   - Many first writes at once into a new folder can fail for one of them.
   - When the computer is very busy while a vault is opened, a task can be added to `Tasks` although another folder was chosen. Seen once in a test.
   - The old "Welcome" note names shortcuts that have changed.
2. **Design of the other pages.** *(Size: medium.)* Look over every main page on phone, tablet and desktop, fix what is wrong, and give them the look of
   the tasks and habits.
3. **Security upkeep.** *(Size: small, then medium.)* Fix the versions of the GitHub Actions, update two packages that are only used for development, and
   review the whole code by hand before a release.

## Then: new features

4. **Turn the symbols on or off.** *(Size: small to medium.)* A switch in *Settings → Tasks* and one in *Settings → Habits*. When it is off, `@`, `^`, `*`, `!`, `%` and `~`
   are plain text in the field for a new one: no suggestions, no expression, and everything is chosen with the buttons. What is written in notes already
   stays understood.
5. **Notification center for missed habits and tasks.** *(Size: medium.)* A bell with a number, on every screen size. It lists what was missed: tasks whose
   day or time has passed, habits that were not done on their day, and reminders that came while Quanta was closed. Each can be ticked, moved to
   another day, opened or put away there.
6. **Change Google and Outlook events from Quanta.** *(Size: large.)* Their events are shown already. To add, move and delete them, Quanta has
   to be registered as an app with Google and Microsoft by whoever runs the server, and everyone signs in there.
