# Quanta: future features

Not built yet, in the order they will be done: what is wrong first, new features last. Each one gets its own milestone. When one is done,
it moves to [finished-features.md](finished-features.md).

## First: fixes

1. **Rest of the security review.** *(Size: medium.)* Sign-in, sharing, linked servers, AI keys, reminders, plugins and opening web pages were read by hand. The rest of
   the code is still to be read before a release: GitHub sync, voice notes, handwriting, export and import, and the locked folders in the browser.

## Then: new features

2. **Turn the calendar widget on or off.** *(Size: small.)* A switch at the top of *Settings → Calendars*, as those for tasks and habits: only for the user, on all their
   devices. When it is off, its button at the side, its commands and its shortcut are hidden. Notes, tasks and other calendars that were added stay.
3. **Turn the symbols on or off.** *(Size: small to medium.)* A switch in *Settings → Tasks* and one in *Settings → Habits*. When it is off, `@`, `^`, `*`, `!`, `%` and `~`
   are plain text in the field for a new one: no suggestions, no expression, and everything is chosen with the buttons. What is written in notes already
   stays understood.
4. **Notification center for missed habits and tasks.** *(Size: medium.)* A bell with a number, on every screen size. It lists what was missed: tasks whose
   day or time has passed, habits that were not done on their day, and reminders that came while Quanta was closed. Each can be ticked, moved to
   another day, opened or put away there.
5. **Change Google and Outlook events from Quanta.** *(Size: large.)* Their events are shown already. To add, move and delete them, Quanta has
   to be registered as an app with Google and Microsoft by whoever runs the server, and everyone signs in there.
