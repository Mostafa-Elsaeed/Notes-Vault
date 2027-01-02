# Quanta: future features

Not built yet, in the order they will be done: what is wrong first, new features last. Each one gets its own milestone. When one is done,
it moves to [finished-features.md](finished-features.md).

## First: fixes

Nothing now.

## Then: new features

- **Task ownership in the UI: stop the edit, tick or delete of a labelled task.** The sync enforces ownership — a task made in Google is shown in Quanta but any change or delete to it in Quanta is undone on the next sync (it is changed or deleted only at Google); tasks made in Quanta stay fully editable. The origin is now on the client (`GET /api/calendars/tasks/imported?vault=`, kept in `lib/calendar/imported.ts`), and such tasks carry a "Google"/"Outlook" label in every task view. What is left is to act on that label: disable the tick box, the detail fields, renaming and delete for a labelled task (with a hint that it is changed in Google), so a change is not offered only to be reverted.
