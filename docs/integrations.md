# Integrations

Setting up GitHub sync, linked servers, AI, voice notes, connected AI apps, calendars, plugins and the Android app. What they do is in the [README](../README.md#features).

- [GitHub sync](#github-sync)
- [Linked servers](#linked-servers)
- [AI](#ai)
- [Voice notes](#voice-notes)
- [Connected AI apps](#connected-ai-apps)
- [Google and Outlook calendars](#google-and-outlook-calendars)
- [Community plugins](#community-plugins)
- [Android app](#android-app)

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

## Linked servers

Two or more Quanta servers can be kept in step, for example one at home and one on a VPS. The admin does it in
**Settings → Server (admin) → Linked servers**:

1. On server **A**: *Create key*. Copy the key; it is shown once and only its hash is stored.
2. On server **B**: enter A's address (`https://notes.example.com`) and the key, then *Link and sync*.

If B is a **new server**, choose **Sync with another server** right after creating its admin account instead. It asks for the same
address and key, and brings everything over before B gets a vault of its own. Use the same email and password as on A.

B does all the work: it pulls A's changes, then pushes its own, on demand or on a schedule. Only B needs to reach A, so
B can sit behind NAT. To sync at once, press the sync icon in the left
bar of either server. The sync time is the same on both, too, and can be changed on either: B asks A for news every
20 seconds. To link more servers, repeat this; changes travel along the links (A ↔ B ↔ C).

### Direction

Each link has a direction, which can be changed on either server:

| Direction | What happens |
| --- | --- |
| **Both ways** (default) | Changes go in both directions. |
| **Other → this server** | This server only receives, for example as a **backup**. Nothing that happens here reaches the other one. |
| **This server → other** | The opposite. |

The sending server refuses changes by itself, so a mistake on the backup cannot reach it. An admin of either server can change the direction, though.
Both servers need a version of Quanta with this feature.

On the server that only receives:

- **Deleted notes and vaults are kept for 30 days.** Every user finds their own under **Settings → Vaults → Kept notes** and can
  restore them, on this server only. A deleted account is disabled, and deleted with its vaults after 30 days unless an admin enables it again.
- **Changes made here stay here**, and the admin sees a warning. When the other server changes the same note, its version gets the name, and
  the one from here is saved next to it as a conflict copy.
- **Revert** makes notes, vault names and passwords the same as on the other server again. The changed and added notes go to the kept notes.
  Vaults that the other server does not have are left alone.
- After going back to *Both ways*, changes and deletions that were made here in the meantime go to the other server. Revert first to avoid that.

A one-way link is no replacement for backups of the database: an overwritten attachment has no older version.

### What is synced

- **Accounts**: email, password, disabled state. Someone who has an account on both servers with the same email ends up
  with one account that sees the vaults from both. The password of A, the server that was linked to, is the one that counts. Admin rights stay per server, and an admin of a server is never
  deleted by another server.
- **Vaults, notes, folders and attachments**, including `.obsidian/`. Every item has the same id on every server.
- **Conflicts**: if a note changed on both servers between two syncs, the version on the server running the sync (B)
  stays, and the other one is saved next to it as `Name (conflict YYYY-MM-DD HHmm).md` on both. A file edited on one
  server and deleted on the other is kept. Two different new files with the same name both survive (one becomes
  `Name (2).md`).

If there is a web proxy in front of A, let it accept large requests (`client_max_body_size 100m;` in nginx). Notes are sent in
smaller parts when it refuses, but a single file that is too large for it is left out, with a warning.

Not synced: GitHub links, public links, server settings and link keys. A key gives full read/write access to every account and note
on the server that issued it, so use HTTPS between servers and remove the link (on either side) if a key leaks.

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

In **Settings → AI**, below "Connect Claude, Codex and other apps", choose the app and press *Connect*. The page then shows what to do, with the
address (`https://<your server>/api/mcp`) and a new key filled in. You sign in to the app itself, on your own computer or phone; Quanta never sees that
account.

- **Claude app** (including the Pro plan): add a custom connector with the address, sign-in method *API key*, header
  `authorization`, and the key. Anthropic's servers make the connection, so the address must be public https:// on port 443.
- **Claude Code**: `claude mcp add --scope user --transport http quanta <address> --header "Authorization: Bearer <key>"`
- **Codex**: in `~/.codex/config.toml`:

  ```toml
  [mcp_servers.quanta]
  url = "<address>"
  http_headers = { "Authorization" = "Bearer <key>" }
  ```
- **Other MCP apps**: Streamable HTTP, with the key as `Authorization: Bearer <key>` or `X-Api-Key: <key>`.

Then ask in that app, for example "Plan my trip to Rome in Quanta: a note, and tasks with days". It can propose notes, tasks, habits, and changes of
them. Apps cannot change anything themselves: what they suggest waits for a review, behind the robot icon in the left sidebar.

## Google and Outlook calendars

Showing events needs no setup: everyone can add a calendar by its address. Events are shown only — Quanta makes and changes tasks, not events. To connect a
Google or Microsoft account (for Google task sync, and to show an account's own calendars), Google and Microsoft want to know the
server. Whoever runs it registers it there once, for one or both, and enters the client ID and secret under *Settings → Google and Outlook*
(or as [environment variables](deployment.md)). Then everyone connects their own account under *Settings → Calendars*.

The server needs an address with `https://`. Enter `https://<your server>/calendar-account` there as the redirect URI, exactly like that.

**Google**, in the [Google Cloud console](https://console.cloud.google.com/):

1. Choose or create a project, and enable the *Google Calendar API*. For task sync, also enable the *Google Tasks API*.
2. In *Google Auth Platform*, give a name and an email address. The audience is *External*, or *Internal* for people of one organization.
3. Under *Clients*, create one of the type *Web application* with the redirect URI. The secret is shown only once.
4. Under *Audience*, publish the app. While it is in *Testing*, only the test users can sign in, and have to do it again every 7 days.

Google warns people at the sign-in until it has verified the app.

**Outlook**, in the [Microsoft Entra admin center](https://entra.microsoft.com/) under *App registrations*:

1. Make a new registration for any Entra ID tenant and personal Microsoft accounts, with the redirect URI of the type *Web*.
2. Under *Certificates & secrets*, create a client secret, and copy its value. It ends on the day that is shown there: enter a new one before.

Quanta asks for the list of calendars, for seeing and changing events, and for tasks, nothing else. It keeps the permission of each account encrypted, and the
events only in memory. Whoever added the same calendar by its address before sees its events twice, and can remove that one.

For **Google task sync** (*Settings → Calendars → Sync tasks*), enable the *Google Tasks API* in the same project. Accounts connected before this was added sign in
again to allow Tasks; until then the calendar still works and only task sync is off. Sync is two-way for dated tasks without a time, and who made a task owns it. A task made in
Quanta goes into the vault's own list ("Quanta — &lt;vault&gt;") and is changed or deleted only from Quanta; a task made in Google — in that list or the account's main (default) list —
is shown in Quanta but changed or deleted only at Google (a change or delete in Quanta is put back on the next sync). A task in the shared default list is taken into one vault only,
and a note removed by sync is kept as a deleted file. A task that came from the account shows a small *Google* (or *Outlook*) label in the task views, so it is clear it is shown only.

## Community plugins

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

## Android app

`android/` is a small app around the web app, for Android 8 and newer (and Huawei tablets that can install APK files). Its first
screen asks for the server's address, your email and your password; after that it opens your notes straight away.

**[Download quanta.apk](https://github.com/cloudcodes-uk/Quanta-Vault/raw/main/android/quanta.apk)**, open it on the device and allow the
installation. Install a newer one over the old one to update.

- Without `http://` or `https://` in front of the address, the app tries HTTPS first and asks before it uses an unencrypted connection.
- **Test connection** checks the address without signing in.
- **Fingerprint:** turn it on in *Settings → Account* in the app (Android 9 and newer, with a fingerprint set up on the device), and enter
  your password once. The app then asks for it when it opens, and after 5 minutes away. The same switch turns it off. It is
  shown only in the app, and needs a server of the same version or newer.
- **Reminders:** turn them on in *Settings → Reminders* in the app, and allow notifications. The app sets the alarms itself, without Google services. On Huawei
  devices, also allow Quanta to start by itself (*Settings → Battery → App launch*), or the system may stop it.
- The password is stored only for the fingerprint, encrypted with a key that the device releases after recognising it. The session is the same as in a browser: it ends after 14 days without use.
- Signing out in the app brings the first screen back, where another server can be chosen.
- The device needs a connection to the server; notes are not kept offline.
- Pages are shown by the device's own *Android System WebView* (on Huawei, *HUAWEI WebView*), which should be version 111 or newer.

To build it, with JDK 21, the Android SDK and Gradle 9.9: `cd android && gradle assembleDebug`. Android installs an
update only if it is signed with the same key as the old version. `ANDROID_KEYSTORE_FILE` and `ANDROID_KEYSTORE_PASSWORD` give
`gradle assembleRelease` a keystore with the key `notesvault`.
