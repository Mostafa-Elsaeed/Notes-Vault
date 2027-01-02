# Quanta: future features

Not built yet, in the order they will be done: what is wrong first, new features last. Each one gets its own milestone. When one is done,
it moves to [finished-features.md](finished-features.md).

## First: fixes

Nothing now.

## Then: new features

- **Task ownership in the UI: show Google-made tasks as read-only.** The sync already enforces ownership — a task made in Google is shown in Quanta but any change or delete to it in Quanta is undone on the next sync (it is changed or deleted only at Google); tasks made in Quanta stay fully editable. What is left is to make this visible: in the task views (list, board, matrix, calendar), mark Google-origin tasks as read-only (no tick, edit or delete, with a small "from Google" hint) so the user is not surprised by a change being reverted. The origin is on `CalendarTaskLink.Origin` ("quanta" / "google") but is not yet on the client, so this needs a way to surface it (an endpoint that lists the Google-origin task paths, or a marker on the note).
