# Quanta: future features

Not built yet, in the order they will be done: what is wrong first, new features last. Each one gets its own milestone. When one is done,
it moves to [finished-features.md](finished-features.md).

## First: fixes

Nothing now.

## Then: new features

### Per-user storage quota

A limit on how much each account may store on the server, so one user (or mass sign-ups) cannot fill the disk. Grew out of the
security testing: open sign-up plus no quota let a stranger exhaust disk space.

- Each user's limit in bytes is: their own override, else the server-wide default, else unlimited.
- **Admin panel → server settings:** a "Storage per user" default that applies to everyone without an override ("for them all").
- **Admin panel → users list:** a per-user limit, next to the usage that the list already shows; clearing it falls back to the default.
- **Config / Docker Compose:** `Quota__DefaultBytes` sets the default (example `1073741824` = 1 GB). Default in code is `0` = unlimited,
  so upgrading an existing server never locks anyone out until a limit is set.
- Enforced on every save through an interceptor (the same mechanism that already caps demo accounts), refusing writes and uploads
  past the limit with a clear message. Demo accounts keep their own stricter cap.
- Migration for both SQLite and PostgreSQL (a nullable `StorageQuotaBytes` column on the user), tests, and docs.
