# Development

For working on Quanta itself. The logo and colours are in [brand.md](brand.md).

- [Parts](#parts)
- [Running it locally](#running-it-locally)
- [Choosing the database](#choosing-the-database)
- [Tests](#tests)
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
The frontend proxies `/api/*` to the backend (`BACKEND_URL`, default `http://localhost:5213`), so the browser
only ever talks to one origin.

## Choosing the database

Configuration uses the normal ASP.NET Core sources (`appsettings.json`, environment variables, command line).

| Setting | Environment variable | Values |
| --- | --- | --- |
| `Database:Provider` | `Database__Provider` | `Sqlite` (default) or `Postgres` |
| `ConnectionStrings:Notes` | `ConnectionStrings__Notes` | e.g. `Data Source=/data/notes.db` or `Host=db;Database=notes;Username=notes;Password=...` |
| `Database:MigrateOnStartup` | `Database__MigrateOnStartup` | `true` (default): apply migrations at startup |
| `Auth:AllowRegistration` | `Auth__AllowRegistration` | `false` to close sign-ups once your accounts exist |
| `Auth:SecureCookie` | `Auth__SecureCookie` | `true` behind HTTPS: always mark the login cookie Secure |
| `DataProtection:KeysPath` | `DataProtection__KeysPath` | folder that keeps login cookies valid across restarts |

Each provider has its own migrations project, because SQLite and PostgreSQL generate different SQL:
`NotesVault.Migrations.Sqlite` and `NotesVault.Migrations.Postgres`. The model only uses features that behave
the same on both (path uniqueness is case-insensitive through a lower-cased `PathKey` column, not a collation).

After changing an entity, add a migration for **both** providers:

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

The API tests start the real app with real migrations on a throw-away SQLite file: auth, isolation between
users, path traversal, nested folder creation, folder rename and move, delete, stale-write conflicts,
revisions, search and sandboxed attachments. Plugin installs are tested against a fake GitHub.

The frontend tests (Vitest) load a test plugin through the real plugin host. They check commands, settings,
views, editor suggestions, post-processors and that turning a plugin off removes everything it added.

## Data model

```
AspNetUsers (Identity) 1─* vaults 1─* vault_entries 1─* entry_revisions
                                      vault_entries 1─0..1 public_shares
                                      vault_entries 1─0..1 handwriting_files 1─* handwriting_parts
                           vaults 1─0..1 github_links 1─* github_synced_files
                           vaults 1─* mcp_keys · edit_suggestions (connected AI apps)
AspNetUsers 1─0..1 ai_connections (plus one row shared by all users)
server_settings (key/value, set from the admin panel)
peer_links 1─* peer_entry_bases · sync_tombstones · peer_user_aliases (server sync)
```

`vault_entries` holds both files and folders, addressed by vault-relative path ("Projects/Idea.md"), which is
how Obsidian's `Vault` API addresses them too. Text files keep `Content`, attachments keep `BinaryContent`.
The fields of supertags are in `.obsidian/supertags.json`; their values are properties in the notes.
Community plugins, their settings and data live in the same table under `.obsidian/`, exactly where Obsidian keeps them.

## API

All routes need the auth cookie except `/api/auth/*`, `/api/public/*` and `/api/health`.

| Method | Route | Purpose |
| --- | --- | --- |
| POST | `/api/auth/register`, `/api/auth/login?useCookies=true` | Identity endpoints |
| GET | `/api/auth/me` · POST `/api/auth/logout` | Current user, sign out |
| GET/POST | `/api/vaults` | List / create vaults |
| PATCH/DELETE | `/api/vaults/{id}` | Rename / delete a vault |
| GET | `/api/vaults/{id}/entries` | All files and folders (stat only) |
| GET | `/api/vaults/{id}/changes?since=` | Stays open and reports every change (one JSON object per line) |
| GET/PUT | `/api/vaults/{id}/files` | Read / write a text file (`expectedVersion` for concurrency) |
| GET/PUT | `/api/vaults/{id}/raw?path=` | Read / upload an attachment (served with a sandbox CSP) |
| POST | `/api/vaults/{id}/folders` · `/api/vaults/{id}/rename` | Create folder / rename or move |
| DELETE | `/api/vaults/{id}/entries?path=` | Delete a file or folder |
| GET | `/api/vaults/{id}/revisions?path=` · `/revisions/{revId}` | Version history |
| GET/PUT/DELETE | `/api/vaults/{id}/shares` | Public links: list / share a note or change its password / stop |
| GET | `/api/public/shares/{token}` · `/images/{imageId}` | A shared note and its images, for visitors |
| POST | `/api/public/shares/{token}/unlock` | Open a password-protected note |
| POST | `/api/vaults/{id}/voice/jobs` | Turn a recording into text in a note |
| GET | `/api/voice` · `/api/voice/jobs` | Whether it is on · the user's recordings in progress (POST `/{id}/retry`, DELETE `/{id}`) |
| PUT | `/api/voice/converted/{id}` | A WAV copy of a format that the server cannot read |
| GET/PUT | `/api/admin/voice` | Speech model, on or off |
| POST | `/api/ai/chat` | Answer a question from the notes sent with it (streamed as JSON lines) |
| GET | `/api/ai` | Whether AI is available, and the user's own connection (without its key) |
| PUT/DELETE | `/api/ai/connection` | The user's own provider, key and model |
| POST | `/api/ai/models` · `/api/ai/run` | List a provider's models · run an action (streamed as JSON lines) |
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
| GET/POST | `/api/setup` | First-run status / create the admin with the setup token |
| GET | `/api/admin/stats` · `/api/admin/users` | Admin: overview, users (admin role required) |
| PATCH/DELETE | `/api/admin/users/{id}` · POST `/password` | Admin: role, disable, delete, reset password |
| GET/PUT | `/api/admin/settings` | Admin: server settings |
| PUT | `/api/admin/features/{id}` | Admin: turn one feature on or off |
| GET | `/api/plugins/directory` | Obsidian's community plugin directory (cached for an hour) |
| POST | `/api/vaults/{id}/plugins` | Install or update a plugin from the directory into the vault |
| GET · POST `keys` · POST `connect` | `/api/admin/peers` | Admin: linked servers, new key, link to a server |
| PATCH/DELETE · POST `/sync` | `/api/admin/peers/{id}` | Admin: change, remove, sync a link |
| POST `/sync/start` · GET `/sync/status` | `/api/admin/peers/{id}` | Admin: sync apart from the request, and how far it is |
| POST `hello` · GET `changes` · POST `apply` · POST `news` · GET `entry` · POST `finish` | `/api/peer/*` | Server to server (bearer key), not for browsers |
