# Development

For working on Quanta itself. How the code is organised is in [architecture.md](architecture.md), its rules in
[CLAUDE.md](../CLAUDE.md), known weak spots in [code-quality.md](code-quality.md), the logo and colours in [brand.md](brand.md).

- [Parts](#parts)
- [Running it locally](#running-it-locally)
- [Choosing the database](#choosing-the-database)
- [Tests](#tests)
- [Adding a feature](#adding-a-feature)
- [From a branch to the image](#from-a-branch-to-the-image)
- [Data model](#data-model)
- [API](#api)

## Parts

| Part | Stack |
| --- | --- |
| `backend/` | ASP.NET Core (.NET 11) minimal API, EF Core 11, ASP.NET Core Identity |
| `frontend/` | Next.js 16 (App Router), React 19, CodeMirror 6, marked + DOMPurify, lucide icons |
| `android/` | Java, a small app around the device's WebView |

## Running it locally

Requires the .NET 11 SDK and Node.js 26 or newer.

```bash
cd backend
dotnet run --project src/NotesVault.Api --launch-profile http     # API on http://localhost:5213
```

```bash
cd frontend
npm install
npm run dev                                                       # UI on http://localhost:3000
```

Open http://localhost:3000 and create an account. The first sign-in creates a "My Vault" with a welcome note.
In development, the frontend proxies `/api/*` to the backend (`BACKEND_URL`, default `http://localhost:5213`), so the browser
only ever talks to one origin.

## Choosing the database

Configuration uses the normal ASP.NET Core sources (`appsettings.json`, environment variables, command line).

| Setting | Environment variable | Values |
| --- | --- | --- |
| `Database:Provider` | `Database__Provider` | `Sqlite` (default) or `Postgres` |
| `ConnectionStrings:Notes` | `ConnectionStrings__Notes` | e.g. `Data Source=/data/notes.db` or `Host=db;Database=notes;Username=notes;Password=...` |
| `Database:MigrateOnStartup` | `Database__MigrateOnStartup` | `true` (default): apply migrations at startup |
| `Auth:AllowRegistration` | `Auth__AllowRegistration` | `false` to close sign-ups once your accounts exist |
| `Auth:SecureCookie` | `Auth__SecureCookie` | `true`: always mark the login cookie Secure. Without it, only when the browser came with HTTPS (`BrowserSafety`) |
| `Auth:RegistrationsPerMinute` | `Auth__RegistrationsPerMinute` | new accounts a minute for the whole server (default `20`): caps mass sign-up |
| `Auth:SignInsPerMinutePerCaller` | `Auth__SignInsPerMinutePerCaller` | sign-in tries a minute per caller address (default `30`), or for the whole server when no proxy address is passed |
| `Auth:CallsPerMinutePerUser` | `Auth__CallsPerMinutePerUser` | other sign-in-area calls a minute per signed-in user (default `120`) |
| `Features:Demo` | `Features__Demo` | demo accounts (`false`); default for the admin's switch |
| `DataProtection:KeysPath` | `DataProtection__KeysPath` | folder that keeps login cookies valid across restarts |
| `ApiDocs:Enabled` | `ApiDocs__Enabled` | `true` (default): serve the API docs; `false` hides them (see [API](#api)) |
| `Quota:DefaultBytes` | `Quota__DefaultBytes` | default storage per user in bytes (`0` = no limit); the admin panel overrides it per user or for all |

Each provider has its own migrations project, because SQLite and PostgreSQL generate different SQL:
`NotesVault.Migrations.Sqlite` and `NotesVault.Migrations.Postgres`. The model only uses features that behave
the same on both (path uniqueness is case-insensitive through a lower-cased `PathKey` column, not a collation).

After changing an entity, add a migration for **both** providers (`dotnet tool restore` in `backend/` installs `dotnet ef`):

```bash
cd backend
dotnet ef migrations add <Name> --project src/NotesVault.Migrations.Sqlite --startup-project src/NotesVault.Api -- --Database:Provider=Sqlite
```

```bash
cd backend
dotnet ef migrations add <Name> --project src/NotesVault.Migrations.Postgres --startup-project src/NotesVault.Api -- --Database:Provider=Postgres "--ConnectionStrings:Notes=Host=localhost;Database=x"
```

## Tests

```bash
cd backend
dotnet test
```

```bash
cd frontend
npm test
```

The API tests start the real app with real migrations on a throw-away SQLite file, and talk to it over HTTP. There is a class per feature.
GitHub, AI providers, the web and speech recognition are replaced by `FakeGitHub`, `FakeAi`, `FakeWeb` and `FakeSpeech`; the sync tests start two
servers and connect them. One class: `dotnet test --filter "FullyQualifiedName~PeerSyncTests"`.

The frontend tests (Vitest, jsdom) are next to the code in `src/lib/` and `src/components/`: `npx vitest run src/lib/merge.test.ts` runs one file.
They cover the logic and the plugin host, but no React components, so look at changes of the UI in a browser. PostgreSQL is only covered by
the smoke test of the image in CI.

## Adding a feature

1. **Entry in the lists of features:** `Named("myFeature")` in `backend/src/NotesVault.Api/Admin/Features.cs`, and the same id with a name and
   description in `frontend/src/lib/features.ts`. Small improvements of an existing feature need no switch of their own.
2. **Data:** can it be a file in the vault or a property in the note? Then history, sync and live updates come for free. Otherwise add an entity in
   `NotesVault.Data`, its table in `NotesDbContext`, and a migration for both databases.
3. **Backend**, if there is any: a folder `MyFeature/` with a service (the rules) and `MyFeatureEndpoints.cs` with `AddMyFeature()` and `MapMyFeature()`,
   both called in `Program.cs`. Use `.RequireAuthorization()` and `.RequireFeature(Features.MyFeature)`.
4. **API client:** types and calls in `frontend/src/lib/api.ts`.
5. **Logic** in `frontend/src/lib/`, with a test next to it. **UI** in `components/workspace/`, hidden with `useFeature("myFeature")`.
   - A command: the `commands` array in `Workspace.tsx`, or `ws/commands.ts`, with `available` for the switch and `keys` for its first shortcut. The user can change the keys, so show them with `useKeyHint`.
   - A settings page: `SettingsModal.tsx` (its content) and `settingsSections.ts` (the `Section` type, and its place in one of the groups). Add its settings to `settingsIndex.ts`, so that the search finds them. A feature that users can turn off for themselves is in `OWN_SWITCHES` (`lib/features.ts`), and its page starts with `OwnFeature`; what the server does by itself for it asks `WhoTurnedOffAsync`.
6. **Check** locked folders, other users, phone size, both themes, two devices at once, and what happens when the switch is off.
   What a stranger may call gets `OnlySmallRequests()`. Something large is read in the endpoint, after the key was checked, never as its parameter.
7. **Tests:** API tests with `ApiFactory` (`UserClientAsync()`, `AdminClientAsync()`); external services are replaced by the `Fake…` classes.
8. **Docs:** `finished-features.md`, `future-features.md`, the README for something visible, and the feature map in [architecture.md](architecture.md).

## From a branch to the image

A pull request runs all tests and builds the image for both processors, with a smoke test on SQLite and PostgreSQL. A merge into `main` does the same and
then publishes `ghcr.io/cloudcodes-uk/quanta-vault`, which takes about ten minutes. When a test fails on `main`, nothing is published, and servers
keep getting the version before.

Migrations run when a server starts, so a released migration can only be followed by another one, never changed.

## Data model

```
AspNetUsers (Identity) 1─* vaults 1─* vault_entries 1─* entry_revisions
                                      vault_entries 1─0..1 public_shares
                               vaults 1─* deleted_files (versions and public link of what was deleted, for a day)
                                      vault_entries 1─0..1 handwriting_files 1─* handwriting_parts
                           vaults 1─0..1 github_links 1─* github_synced_files
                           vaults 1─* mcp_keys · edit_suggestions (connected AI apps)
AspNetUsers 1─0..1 ai_connections (plus one row shared by all users)
server_settings (key/value, set from the admin panel)
peer_links 1─* peer_entry_bases · sync_tombstones · peer_user_aliases (server sync)
AspNetUsers 1─* kept_files (removed by one-way sync, for 30 days) · vaults 1─* voice_jobs
AspNetUsers 1─* calendar_accounts (Google, Outlook) 1─* calendar_feeds (those added by address have no account)
AspNetUsers 1─* user_preferences · AspNetUsers 1─* push_devices · vaults 1─* reminders (sent when due; the list comes from the app)
```

`vault_entries` holds both files and folders, addressed by vault-relative path ("Projects/Idea.md"), which is
how Obsidian's `Vault` API addresses them too. Text files keep `Content`, attachments keep `BinaryContent`.
Community plugins, their settings and data live in the same table under `.obsidian/`, exactly where Obsidian keeps them.

## API

All routes need the auth cookie except `/api/auth/*`, `/api/public/*` and `/api/health`.

The whole API is described by an OpenAPI document at `/api/openapi/v1.json`, with a Swagger UI to browse and try it at
`/api/docs`. Both are grouped by the feature tags the endpoints already carry. "Try it out" uses the session cookie of the
browser, so sign in first. Turn both off with `ApiDocs__Enabled=false`; the Swagger UI ships its own files and needs no internet.

| Method | Route | Purpose |
| --- | --- | --- |
| POST | `/api/auth/register`, `/api/auth/login?useCookies=true` | Identity endpoints |
| GET | `/api/auth/me` · POST `/api/auth/logout` | Current user, sign out |
| GET | `/api/auth/storage` | Bytes stored, the limit (`0` = none) and the size of each vault |
| GET/POST | `/api/vaults` | List / create vaults |
| PUT | `/api/vaults/order` | Put the vaults in an order (`ids`) |
| GET/PUT | `/api/preferences` · `/api/preferences/{name}` | Settings that a user has on all devices |
| PATCH/DELETE | `/api/vaults/{id}` | Rename / delete a vault |
| GET | `/api/vaults/{id}/entries` | All files and folders (stat only) |
| GET | `/api/vaults/{id}/changes?since=` | Stays open and reports every change (one JSON object per line) |
| GET/PUT | `/api/vaults/{id}/files` | Read / write a text file (`expectedVersion` for concurrency) |
| GET/PUT | `/api/vaults/{id}/raw?path=` | Read / upload an attachment (served with a sandbox CSP) |
| POST | `/api/vaults/{id}/folders` · `/api/vaults/{id}/rename` | Create folder / rename or move |
| DELETE | `/api/vaults/{id}/entries?path=` | Delete a file or folder |
| POST | `/api/vaults/{id}/entries/bring-back` | For a deleted file or folder that was written again to undo that: its versions and public links, and those of what is in it. Body: `path` |
| GET | `/api/vaults/{id}/revisions?path=` · `/revisions/{revId}` | Version history |
| GET/PUT/DELETE | `/api/vaults/{id}/shares` | Public links: list / share a note or change its password / stop |
| GET | `/api/public/shares/{token}` · `/images/{imageId}` | A shared note and its images, or the list of files of a shared folder, for visitors |
| GET | `/api/public/shares/{token}/notes/{noteId}` · `/images/{imageId}` · `/files/{fileId}` | A note in a shared folder, its images, and a file that is not a note |
| POST | `/api/public/shares/{token}/unlock` | Open a password-protected note |
| POST | `/api/vaults/{id}/voice/jobs` | Turn a recording into text in a note |
| GET | `/api/voice` · `/api/voice/jobs` | Whether it is on · the user's recordings in progress (POST `/{id}/retry`, DELETE `/{id}`) |
| PUT | `/api/voice/converted/{id}` | A WAV copy of a format that the server cannot read |
| GET/PUT | `/api/admin/voice` | Speech model, on or off |
| POST | `/api/ai/chat` | Answer a question from the notes sent with it (streamed as JSON lines) |
| GET | `/api/ai` | Whether AI is available, and the user's own connection (without its key) |
| PUT/DELETE | `/api/ai/connection` | The user's own provider, key and model |
| POST | `/api/ai/models` · `/api/ai/run` | List a provider's models · run an action (streamed as JSON lines) |
| GET/POST/PUT/DELETE | `/api/calendars` · `/{id}` | Calendars from elsewhere: list / add by address / change name, colour, shown / remove |
| GET | `/api/calendars/events?from=&to=` | The events of all that are shown |
| POST/PATCH/DELETE | `/api/calendars/{id}/events?event=` | Add / change / delete an event of a connected account |
| GET/DELETE | `/api/calendars/accounts` · `/{accountId}` | Connected accounts, and where one can sign in · disconnect |
| POST | `/api/calendars/accounts/connect` · `/finish` | The page of Google or Microsoft to sign in · what they sent back |
| GET | `/api/calendars/accounts/{accountId}/tasks-check` | Whether the Google Tasks API can be used for this account (on, needs the tasks permission, or off for the project) |
| POST | `/api/calendars/tasks/sync` | Sends a vault's dated tasks to the connected Google account (body `{ vaultId }`) |
| GET/PUT/DELETE | `/api/admin/calendars` · `/{provider}` | The registrations of the server (without the secret) |
| POST | `/api/clip/page` | Download a web page for the clipper |
| POST | `/api/vaults/{id}/clip/image` | Download an image into the vault |
| POST | `/api/vaults/{id}/clip/saved-page` · `/update` | Save a whole page as one HTML file · replace it by the page as it is now |
| POST | `/api/clip/live` | Whether a page can be shown from its site, or a fresh copy of it |
| POST | `/api/mcp` | MCP server for connected AI apps; needs one of their keys instead of the cookie |
| GET/POST/DELETE | `/api/mcp-keys` · `/{keyId}` | Keys of connected apps |
| GET/DELETE | `/api/vaults/{id}/suggestions` · `/{suggestionId}` | Suggested changes: list / show / reject |
| POST | `/api/vaults/{id}/suggestions/{suggestionId}/accept` | Save a suggested change |
| GET/PUT | `/api/admin/ai` | Who provides the key |
| PUT/DELETE/POST | `/api/admin/ai/connection` · `/models` | The connection shared by all users |
| GET | `/api/vaults/{id}/search?q=` | Search names and content |
| GET/PUT/DELETE | `/api/vaults/{id}/github` · POST `/github/sync` | GitHub link settings / sync now |
| GET | `/api/auth/options` | For visitors: sign-ups, setup needed, demo |
| POST | `/api/demo` | Make a demo account and sign in to it |
| GET/POST | `/api/setup` | First-run status / create the admin with the setup token |
| GET | `/api/admin/stats` · `/api/admin/users` | Admin: overview, users (admin role required) |
| PATCH/DELETE | `/api/admin/users/{id}` · POST `/password` | Admin: role, disable, delete, reset password |
| GET/PUT | `/api/admin/settings` | Admin: server settings |
| PUT | `/api/admin/features/{id}` | Admin: turn one feature on or off |
| GET | `/api/plugins/directory` | Obsidian's community plugin directory (cached for an hour) |
| POST | `/api/vaults/{id}/plugins` | Install or update a plugin from the directory into the vault |
| GET · POST `keys` · POST `connect` | `/api/admin/peers` | Admin: linked servers, new key, link to a server |
| PATCH/DELETE · POST `/sync` | `/api/admin/peers/{id}` | Admin: change, remove, sync a link |
| POST `/sync/start` · GET `/sync/status` · POST `/revert` | `/api/admin/peers/{id}` | Admin: sync apart from the request, and how far it is · undo local changes on a receiving server |
| GET · POST `/{id}/restore` · DELETE `/{id}` | `/api/kept` | The user's files that one-way sync removed |
| POST `hello` · GET `changes` · POST `apply` · POST `news` · GET `entry` · POST `finish` | `/api/peer/*` | Server to server (bearer key), not for browsers |
