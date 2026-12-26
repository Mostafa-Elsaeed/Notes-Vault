<h1 align="center"><img src="docs/quanta.svg" alt="Quanta: the networked note architecture" width="720"></h1>

**Quanta** is a self-hosted, multi-user markdown knowledge base with an Obsidian-style interface.
Notes live in a database (SQLite or PostgreSQL, chosen at deploy time) instead of a folder on disk.
The server-side structure takes ideas from [Trilium](https://github.com/TriliumNext/trilium): notes in a
database, revisions, one server for many devices.

Quanta was called *Notes Vault* before. The Docker image, the repository and the names in the settings are still `notes-vault`, so
existing servers update as usual.

| Part | Stack |
| --- | --- |
| `backend/` | ASP.NET Core (.NET 11) minimal API, EF Core 11, ASP.NET Core Identity |
| `frontend/` | Next.js 16 (App Router), React 19, CodeMirror 6, marked + DOMPurify, lucide icons |

## What works

The full lists: [finished features](finished-features.md) and [future features](future-features.md). The logo and colours: [docs/brand.md](docs/brand.md).

- Accounts: register, sign in (HttpOnly, SameSite=Strict cookie), sign out. Registration can be closed.
- Several vaults per user. Every query is scoped to the signed-in owner, so another user's vault answers 404.
- Obsidian-style workspace: ribbon, file explorer, tabs with back/forward history, left and right sidebars
  you can resize, status bar, dark and light themes, accent colour.
- Editor: CodeMirror 6 with **live preview** (syntax hidden except near the cursor), source mode,
  `[[` link autocomplete, paste or drop images to upload, an editable inline title that renames the file.
- Reading view: wikilinks, `![[embeds]]` (images and notes), `#tags`, `==highlights==`, `> [!callouts]`, tasks.
- Clicking an unresolved link creates the note. Links resolve the way Obsidian does (shortest unambiguous path).
- Backlinks (linked and unlinked mentions), outgoing links, outline, tag pane, full-text search (server side).
- Quick switcher (Ctrl+O), command palette (Ctrl+P, or pull a note down from its top on a touch screen), hotkeys (Ctrl+N, Ctrl+E, Ctrl+W, Ctrl+T, F2, Alt+←/→).
- Drag and drop in the file explorer, context menus, rename and move of folders with everything inside.
- Version history: a slider scrubs through a note's past versions, shows what changed and restores any of them.
- Public sharing: one note as a read-only web page, as an open or a password-protected link.
- AI on a note (summarize, rewrite, action items, tags) with Anthropic, OpenAI, Gemini or a local model (Ollama, LM Studio). Changes are reviewed before they are saved.
- AI chat in the sidebar that answers questions from your notes and links to them.
- Web clipper: save a web page as a readable note, or complete with its design: as a copy that works offline, or as a live view.
- Research and cite: open a PDF or saved page next to a note; a selected passage becomes a quote that links back to it.
- Whiteboard for a stylus: pressure, palm rejection, fingers that only move the page, highlighter, lasso, lined paper and shapes. The same pen writes on PDFs, and both can be saved as normal PDFs. Search finds handwriting once the AI may read it.
- Supertags: give a tag like `#book` or `#project` its own fields, and see its notes as a table, a board, a calendar or a gallery. Everything stays plain Markdown.
- Android app: enter your server and sign in, and it opens like any other app.
- Live updates: a change on one device shows up on the others at once, and typing on two at the same time is merged.
- Voice notes: record in the browser and get text, speakers and action items in your note. The speech model runs on your server.
- Connected AI apps: Claude, Claude Code, Cursor and other MCP apps can search and read a vault and suggest edits, with your own subscription there.
- Optimistic concurrency: every write carries the version it was based on, and a stale write gets 409
  instead of overwriting another device's change.
- First-run admin account (setup token in the log) and an admin panel: users, sign-ups, stats.
- Two-way [GitHub sync](#github-sync) per vault, compatible with the Obsidian Git plugin.
- [Linked servers](#linking-servers-server-sync): two-way sync of accounts, vaults and notes between servers.
- [Community plugins](#community-plugins-milestone-2): install Obsidian plugins from the official directory and run them in the browser.

## Deploying with Docker

Every push to `main` runs the tests, builds one image containing the API and the web server, smoke-tests it
against SQLite and PostgreSQL, and publishes it as `ghcr.io/mostafa-elsaeed/notes-vault:latest`
(plus a `sha-…` tag, and a version tag for `v*` git tags). The image is multi-arch: `linux/amd64` and `linux/arm64` (Raspberry Pi 4/5 with a 64-bit OS, Ampere/Graviton, Apple silicon); Docker pulls the right one.

### Example: SQLite

The simplest setup: one container, with the database in a folder on the server. Save this as
`docker-compose.yml` in an empty folder:

```yaml
services:
  notes-vault:
    image: ghcr.io/mostafa-elsaeed/notes-vault:latest
    container_name: notes-vault
    restart: unless-stopped
    ports:
      - "3000:3000"            # change the left side to use another port on the server, e.g. "3005:3000"
    environment:
      Database__Provider: Sqlite
      ConnectionStrings__Notes: Data Source=/data/notes.db
      Auth__AllowRegistration: "true"   # set to "false" once your accounts exist
      Auth__SecureCookie: "false"       # set to "true" when it is served over HTTPS
    volumes:
      - ./notes-data:/data     # notes.db and the login keys; back up this folder
```

```bash
docker compose up -d
curl http://localhost:3000/api/health     # {"status":"ok","database":"Sqlite"}
```

### First start: the admin account

On first start the server has no admin, so sign-ups are closed and it prints a one-time **setup token** in its log:

```bash
docker compose logs notes-vault | grep -A3 "setup token"
```

Open `http://<server>:3000`; it shows the setup page. Paste the token and choose the admin email and password
(to make an existing account the admin, enter that account's email and password instead). The token works once and
changes on every restart until setup is done. The admin then finds **Server (admin)** in Settings: an overview
(users, vaults, notes, storage, database, version, uptime), user management (make admin, disable, reset
password, delete) and server settings such as opening or closing sign-ups.

On first start the container makes its `app` user (uid 1654) the
owner of `./notes-data`, so the folder may be a host path or a named volume.

### Example: PostgreSQL

```yaml
services:
  notes-vault:
    image: ghcr.io/mostafa-elsaeed/notes-vault:latest
    container_name: notes-vault
    restart: unless-stopped
    ports:
      - "3000:3000"
    environment:
      Database__Provider: Postgres
      ConnectionStrings__Notes: Host=postgres;Database=notesvault;Username=notesvault;Password=change-me
      Auth__AllowRegistration: "true"
      Auth__SecureCookie: "false"
    volumes:
      - ./notes-data:/data     # login keys
    depends_on:
      postgres:
        condition: service_healthy

  postgres:
    image: postgres:17-alpine
    container_name: notes-vault-db
    restart: unless-stopped
    environment:
      POSTGRES_DB: notesvault
      POSTGRES_USER: notesvault
      POSTGRES_PASSWORD: change-me   # same password as in ConnectionStrings__Notes
    volumes:
      - ./postgres-data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U notesvault -d notesvault"]
      interval: 5s
      retries: 20
```

The database tables are created and upgraded automatically when the container starts.

### Settings

| Variable | Default | Description |
| --- | --- | --- |
| `Database__Provider` | `Sqlite` | `Sqlite` or `Postgres` |
| `ConnectionStrings__Notes` | `Data Source=/data/notes.db` | Connection string for the chosen provider |
| `Auth__AllowRegistration` | `true` | `false` stops new sign-ups |
| `Auth__SecureCookie` | `false` | `true` marks the login cookie HTTPS-only; use it behind an HTTPS reverse proxy |
| `Database__MigrateOnStartup` | `true` | Create and upgrade the database schema at startup |
| `GitHub__Enabled` | `true` | Default for the admin's "GitHub sync" switch |
| `Plugins__Enabled` | `true` | Default for the admin's "Community plugins" switch (installing plugins) |
| `Sharing__Enabled` | `true` | Default for the admin's "Public sharing" switch |
| `Clipper__Enabled` | `true` | Default for the admin's "Web clipper" switch |
| `Clipper__AllowPrivateAddresses` | `false` | Let users clip pages from the server's own network, such as a local wiki. Every user can then read web pages on that network |
| `Mcp__Enabled` | `true` | Default for the admin's "Connected AI apps" switch |
| `Features__<name>` | `true` | Defaults for the other feature switches under *Server settings*: `Ai`, `Chat`, `Voice`, `HandwritingSearch`, `Live`, `History`, `Whiteboards`, `PdfInk`, `PdfExport`, `LockedFolders`, `Supertags`, `Citing`, `Split`, `PullDown` |
| `Voice__Path` | `/data/voice` in the image | Where the speech models are kept |
| `Ai__Mode` | `personal` | Default for who provides the AI key: `shared` (one key for all), `personal` (each user's own) or `off` |

To update: `docker compose pull && docker compose up -d`.

### Using the repository's compose file

The [`docker-compose.yml`](docker-compose.yml) in this repository does the same, driven by a `.env` file.
Copy it and `.env.example` (renamed to `.env`) to your server, then:

```bash
docker compose up -d                       # SQLite, data in the notes-data volume
docker compose --profile postgres up -d    # PostgreSQL: first set DB_PROVIDER / DB_CONNECTION / POSTGRES_PASSWORD in .env
```

Inside the container the API only listens on `127.0.0.1:5213`; the Next.js server on port 3000 serves the UI
and proxies `/api` to it, so there is a single port to expose. Both run as the unprivileged `app` user.

### Publishing to Docker Hub as well

Add two repository secrets under GitHub → Settings → Secrets and variables → Actions:

| Secret | Value |
| --- | --- |
| `DOCKERHUB_USERNAME` | Your Docker Hub username |
| `DOCKERHUB_TOKEN` | A Docker Hub personal access token with **Read, Write, Delete** scope (Delete is needed to update the description) |

From then on every build also pushes `<username>/notes-vault` to Docker Hub with the same tags, and pushes to
`main` update the Docker Hub page from [`docker/DOCKERHUB.md`](docker/DOCKERHUB.md). To use that image with
compose, set `NOTES_VAULT_IMAGE=<username>/notes-vault:latest` in `.env`.

## Android app

`android/` is a small app around the web app, for Android 8 and newer (and Huawei tablets that can install APK files). Its first
screen asks for the server's address, your email and your password; after that it opens your notes straight away.

**[Download quanta.apk](https://github.com/Mostafa-Elsaeed/Notes-Vault/raw/main/android/quanta.apk)**, open it on the device and allow the
installation. Install a newer one over the old one to update.

- Without `http://` or `https://` in front of the address, the app tries HTTPS first and asks before it uses an unencrypted connection.
- **Test connection** checks the address without signing in.
- The password is not stored. The session is the same as in a browser: it ends after 14 days without use.
- Signing out in the app brings the first screen back, where another server can be chosen.
- The device needs a connection to the server; notes are not kept offline.
- Pages are shown by the device's own *Android System WebView* (on Huawei, *HUAWEI WebView*), which should be version 111 or newer.

To build it, with JDK 21, the Android SDK and Gradle 9.9: `cd android && gradle assembleDebug`. Android installs an
update only if it is signed with the same key as the old version. `ANDROID_KEYSTORE_FILE` and `ANDROID_KEYSTORE_PASSWORD` give
`gradle assembleRelease` a keystore with the key `notesvault`.

## GitHub sync

Each user can link a vault to a GitHub repository in **Settings → GitHub sync**: the repository (`owner/name` or
its URL, a new empty repository is fine), an optional branch, a
[fine-grained personal access token](https://github.com/settings/personal-access-tokens/new) limited to that
repository with **Contents: Read and write**, and how often to sync automatically. The command palette has
**GitHub: Sync now**.

It works like the Obsidian Git plugin, so the same repository can be used from Obsidian on a laptop or phone:

- The server remembers each file's state after the last sync. A file changed only here is committed to GitHub; a
  file changed only on GitHub (another device, Obsidian Git, an edit on github.com) is written here.
- A file changed on both sides keeps this vault's version, and GitHub's version is saved next to it as
  `Name (conflict YYYY-MM-DD HHmm).md`, so nothing is lost. A file deleted on one side and edited on the other is kept.
- Each sync pushes one commit that only fast-forwards the branch; it never force-pushes. If someone pushes in
  the middle of a sync, it starts over.
- Everything in the vault is synced, `.obsidian/` included. Files over 50 MB and names a vault cannot hold are
  skipped with a warning. It uses GitHub's REST API, so the server needs no git installation.

Tokens are encrypted with the server's data-protection keys (in `/data/keys`). The admin can turn GitHub sync
off for the whole server.

## Linking servers (server sync)

Two or more Quanta servers can be kept in step, for example one at home and one on a VPS. The admin does it in
**Settings → Server (admin) → Linked servers**:

1. On server **A**: *Create key*. Copy the key; it is shown once and only its hash is stored.
2. On server **B**: enter A's address (`https://notes.example.com`) and the key, then *Link and sync*.

B does all the work: it pulls A's changes, then pushes its own, on demand or on a schedule. Only B needs to reach A, so
B can sit behind NAT. To link more servers, repeat this; changes travel along the links (A ↔ B ↔ C).

What is synced, both ways:

- **Accounts**: email, password, disabled state. Someone who has an account on both servers with the same email ends up
  with one account that sees the vaults from both. Admin rights stay per server, and an admin of a server is never
  deleted by another server.
- **Vaults, notes, folders and attachments**, including `.obsidian/`. Every item has the same id on every server.
- **Conflicts**: if a note changed on both servers between two syncs, the version on the server running the sync (B)
  stays, and the other one is saved next to it as `Name (conflict YYYY-MM-DD HHmm).md` on both. A file edited on one
  server and deleted on the other is kept. Two different new files with the same name both survive (one becomes
  `Name (2).md`).

Not synced: GitHub links, public links, server settings and link keys. A key gives full read/write access to every account and note
on the server that issued it, so use HTTPS between servers and remove the link (on either side) if a key leaks.

## Running it locally

Requires the .NET 11 SDK and Node.js 26 or newer.

```powershell
cd backend
dotnet run --project src/NotesVault.Api --launch-profile http     # API on http://localhost:5213
```

```powershell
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

```powershell
cd backend
dotnet ef migrations add <Name> --project src/NotesVault.Migrations.Sqlite --startup-project src/NotesVault.Api -- --Database:Provider=Sqlite
```

```powershell
cd backend
dotnet ef migrations add <Name> --project src/NotesVault.Migrations.Postgres --startup-project src/NotesVault.Api -- --Database:Provider=Postgres "--ConnectionStrings:Notes=Host=localhost;Database=x"
```

## Tests

```powershell
cd backend
dotnet test
```

```powershell
cd frontend
npm test
```

The API tests start the real app with real migrations on a throw-away SQLite file: auth, isolation between
users, path traversal, nested folder creation, folder rename and move, delete, stale-write conflicts,
revisions, search and sandboxed attachments. Plugin installs are tested against a fake GitHub.

The frontend tests (Vitest) load a test plugin through the real plugin host. They check commands, settings,
views, editor suggestions, post-processors and that turning a plugin off removes everything it added.

## AI

An admin chooses under **Settings → AI** (in the *Server (admin)* group) whether one key serves all users or every user
adds their own. Supported are Anthropic, OpenAI, Gemini and any server with an OpenAI-compatible API.

For a local model, choose **Local or other server** and enter the address as the Quanta server sees it:

| | Quanta without Docker | Quanta in Docker |
| --- | --- | --- |
| Ollama | `http://localhost:11434/v1` | `http://host.docker.internal:11434/v1` |
| LM Studio | `http://localhost:1234/v1` | `http://host.docker.internal:1234/v1` |

On Linux, `host.docker.internal` needs `extra_hosts: ["host.docker.internal:host-gateway"]` on the `notes-vault` service
(the repository's compose file has it), and Ollama has to accept connections from Docker (`OLLAMA_HOST=0.0.0.0`; keep
its port closed to the internet). Ollama's default context is short; for long notes, create a model with a larger `num_ctx`.

The chat (speech bubble icon in the right sidebar) uses the same connection. Settings → AI moves it to the left sidebar or
hides it. The browser picks the open note, the notes that fit a question and a few recent ones, and sends them along: up to about 60,000 characters, or 16,000 for a
custom server. A local model needs a context window that holds this: about 8,000 tokens, more for a long chat (in Ollama, raise
`OLLAMA_CONTEXT_LENGTH`). The chat is kept in the browser tab only.

### Search in handwriting

**Settings → AI → Search in handwriting** lets the same connection read what is written with a pen on whiteboards and PDFs.
It is off until a user turns it on. The browser draws the pen's lines, without the PDF behind them, and the server sends these
pictures to the provider and keeps the text in its database, for search only. The model has to be able to see pictures; for a
local one, choose a vision model. Locked folders are never read. The text is not part of the vault's files, so GitHub sync and
linked servers don't get it.

## Voice notes

An admin chooses the speech model under **Settings → Voice notes** (in the *Server (admin)* group). It is downloaded once,
with the first recording, from huggingface.co and github.com, and its checksum is verified. After that, transcribing needs
no internet connection. The default model, *Balanced*, needs about 1.2 GB of free memory while it works.

Browsers only allow the microphone on `https://` addresses and on `localhost`, so put the server behind an HTTPS reverse
proxy to record from a phone. The proxy must allow uploads of 50 MB, the limit for one file.

## Connected AI apps

Create a key in **Settings → Connected AI apps**. The page shows the address (`https://<your server>/api/mcp`) and the key.

- **Claude app** (including the Pro plan): add a custom connector with the address, sign-in method *API key*, header
  `authorization`, and the key. Anthropic's servers make the connection, so the address must be public https:// on port 443.
- **Claude Code**: `claude mcp add --transport http notes-vault <address> --header "Authorization: Bearer <key>"`
- **Other MCP apps**: Streamable HTTP, with the key as `Authorization: Bearer <key>` or `X-Api-Key: <key>`.

Apps cannot change notes. What they suggest waits for a review, behind the robot icon in the left sidebar.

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
| GET | `/api/plugins/directory` | Obsidian's community plugin directory (cached for an hour) |
| POST | `/api/vaults/{id}/plugins` | Install or update a plugin from the directory into the vault |
| GET · POST `keys` · POST `connect` | `/api/admin/peers` | Admin: linked servers, new key, link to a server |
| PATCH/DELETE · POST `/sync` | `/api/admin/peers/{id}` | Admin: change, remove, sync a link |
| POST `hello` · GET `changes` · POST `apply` | `/api/peer/*` | Server to server (bearer key), not for browsers |

## Community plugins (milestone 2)

Obsidian community plugins can be installed and run in the browser.

**Installing.** Settings → Community plugins → Browse lists Obsidian's official plugin directory. Install downloads
the plugin's latest GitHub release (`main.js`, `manifest.json`, `styles.css`) on the server and stores it in the
vault under `.obsidian/plugins/<id>/`, which is where Obsidian keeps it too. The list of plugins turned on is
`.obsidian/community-plugins.json`, and a plugin's settings are its `data.json`. So a vault synced with Obsidian
(GitHub sync or a linked server) keeps the same plugins and settings.

**Safety.**

- The server only downloads plugins listed in Obsidian's directory, from their own GitHub repository.
  It never fetches an arbitrary URL.
- Plugins marked desktop-only are refused, because they need Node.js or Electron.
- A plugin is code that runs in your browser with your access. Plugins only run in a browser where you turned on
  "Turn on community plugins in this browser". That choice is per browser and off by default.
- The admin can turn plugins off for the whole server in Server settings → Community plugins (or
  `Plugins__Enabled=false`).

**What plugins can use.** The `obsidian` module is re-implemented in `frontend/src/lib/plugins/`:

- Core: `Plugin` with `loadData`/`saveData`, plus commands with hotkeys and editor or check callbacks.
- UI hooks: ribbon icons, status bar items, settings tabs (`PluginSettingTab`, `Setting` and all its controls).
- Dialogs and menus: `Modal`, `SuggestModal`/`FuzzySuggestModal`, `EditorSuggest` (suggestions while typing),
  `Menu` and `Notice`.
- Files: `Vault` and `DataAdapter`, `TFile`/`TFolder`, `MetadataCache`, `FileManager.processFrontMatter`.
- Workspace: its events, sidebar views (`ItemView`), and `MarkdownView` with an `Editor` over CodeMirror 6.
- Extending the editor and reading view: `registerEditorExtension`, `registerMarkdownPostProcessor` and
  `registerMarkdownCodeBlockProcessor`.
- Helpers: `requestUrl`, `moment`, `setIcon` (Lucide), `parseYaml` and friends.

Plugins can also `require` the CodeMirror and Lezer packages.

Tried with real plugins: Calendar, Natural Language Dates, Admonition and Reading Time work. Tag Wrangler loads,
but its features act on Obsidian's own tag pane, which this app does not have.

**Limits.**

- Plugins that need Node.js, Electron or Obsidian internals beyond the public API will not work.
- `requestUrl` is a normal browser request, so sites that do not allow cross-origin requests fail.

## Other next steps

- Live preview widgets for callouts, tables and embeds; split panes; graph view; canvas.
- Automatic link updates when a file is renamed.
- Pushing changes made on another device to open sessions (SignalR) instead of reporting a conflict.
