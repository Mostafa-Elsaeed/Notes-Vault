# Quanta: future features

Not built yet, in the order they will be done: what is wrong first, new features last. Each one gets its own milestone. When one is done,
it moves to [finished-features.md](finished-features.md).

## First: fixes

- **Google tasks added in Google do not come into Quanta.** The owner added a task in Google Tasks (21/01/2027) and it never appeared in Quanta, even after *Sync now*. Reverse import reads only the per-vault `Quanta — <vault>` list, so a task added to the default Google Tasks list is missed. Make import pick up the owner's Google tasks wherever they are, into the vault being synced, without mixing vaults.

## Then: new features

- **Task ownership: Google-made tasks are read-only in Quanta.** The owner wants a clear rule: a task created in Google only shows in Quanta (no editing or deleting it from Quanta); only tasks created in Quanta can be edited or deleted here. The note already records the origin (`CalendarTaskLink.Origin` = "quanta" / "google"); use it to lock editing/ticking/deleting of Google-origin task notes in the task views, and to keep the existing deletion rule (delete a Google task in Google; delete a Quanta task in Quanta).
