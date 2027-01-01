<h1 align="center"><img src="docs/quanta.svg" alt="Quanta: the networked note architecture" width="720"></h1>

**Quanta is a self-hosted, multi-user markdown knowledge base inspired by [Obsidian](https://obsidian.md).**

Write on your PC, draw on your tablet, and add a thought from your phone. Everything is in one place, on a server that belongs to
you, and your notes stay plain Markdown.

[![Tests and image](https://github.com/cloudcodes-uk/Quanta-Vault/actions/workflows/docker.yml/badge.svg?branch=main)](https://github.com/cloudcodes-uk/Quanta-Vault/actions/workflows/docker.yml)

**[Quick start](#quick-start)** · **[Features](#features)** · **[Compare](#how-it-compares)** · **[Android app](#android-app)** · **[Documentation](#documentation)** · **[Download the APK](https://github.com/cloudcodes-uk/Quanta-Vault/raw/main/android/quanta.apk)**

![A tour: writing and linking notes, the command prompt, tasks, habits, reminders, the focus timer, calendars, tables that calculate, version history, whiteboard, PDFs, quotes, web clipper, voice notes, AI for notes and boards, live updates, sharing, locked folders, sync, plugins, the admin panel, own icons and export](docs/screenshots/demo.gif)

<p align="center"><sub>A tour of two minutes. It starts again by itself.</sub></p>

## Who it is for

| | |
| --- | --- |
| **Students and researchers** | Read PDFs and web pages next to your notes, and quote them with a link back to the exact place. |
| **People who plan their day** | Tasks, habits, reminders and a calendar, kept as notes beside the others. |
| **People who write by hand** | A pen with pressure on whiteboards and PDFs. The resting hand is ignored. |
| **Families and small teams** | One server, with an account and private vaults for each person. |
| **People who want their data at home** | One Docker container on a small server or a Raspberry Pi. Notes can sync with GitHub and open in Obsidian. |

![The same vault on a PC, a tablet and a phone](docs/screenshots/devices.webp)

## Quick start

You need a server with [Docker](https://docs.docker.com/get-docker/). Save this as `docker-compose.yml` in an empty folder:

```yaml
services:
  notes-vault:
    image: ghcr.io/cloudcodes-uk/quanta-vault:latest
    container_name: notes-vault
    restart: unless-stopped
    ports:
      - "3000:3000"
    volumes:
      - ./notes-data:/data     # the database and the login keys; back up this folder
```

Start it, and read the one-time **setup token** from its log:

```bash
docker compose up -d
docker compose logs notes-vault | grep -A3 "setup token"
```

Open `http://<server>:3000`, paste the token, and choose the admin's email and password. Then start with a new
vault, or [bring everything over from another Quanta server](docs/integrations.md#linked-servers).
From then on, everyone signs in at that address. To let people try the app without an account, turn on
[demo accounts](docs/deployment.md#demo-accounts).

To update: `docker compose pull && docker compose up -d`.

> [!TIP]
> Put the server behind an HTTPS reverse proxy before you use it over the internet, and set `Auth__SecureCookie=true`. Browsers
> allow the microphone for voice notes only over HTTPS. PostgreSQL and all settings are in [docs/deployment.md](docs/deployment.md).

## Features

### Links and search

- **Backlinks**, also for mentions that are not linked yet, outgoing links, an outline and a list of tags beside each note.
- Links find their note the way Obsidian does. A click on a link without a note creates it.
- **Full-text search** in names and contents, and a quick switcher (<kbd>Alt</kbd> <kbd>O</kbd>).
- The **command prompt** (<kbd>Alt</kbd> <kbd>P</kbd>) runs everything: open notes, add tasks, arrange tiles, work out a sum. It puts first what you use often, and takes
  favourites and short names of your own. On a touch screen, pull a note down from its top.

![The command palette with its keyboard shortcuts](docs/screenshots/palette.webp)

### Tasks and habits

- **Tasks** as a list, a board, a matrix or a calendar by month, week or day. Write them as you would say them: `Call Omar tomorrow 5pm !high #work ~Clients`. It says in plain words
  what it understood. They can repeat (`*monthly`), have subtasks, and get statuses of your own.
- **Habits** with the same look: a list, a board, a week or a calendar, one tap for each day, streaks, and routines such as "Gym days".
- **Prayer times**: choose your country and city, and the five daily prayers are habits with the times of each day, with a reminder some minutes before.
- **Reminders** on your devices, also while Quanta is closed, and quiet for habits while you sleep.
- **A bell for what you missed**: tasks whose time has passed and habits that were not done, to tick, move or put away in one place.
- A **focus timer** for a task or habit, with breaks. The time is added to the task.
- All of them are plain Markdown notes in your vault.

### Calendar

A small calendar beside your notes opens the note of a day or a month, and shows the tasks of each day. The events of **Google, Outlook and other
calendars** can be shown there, too. With your Google or Outlook account connected, you also add, move, change and delete events from Quanta.

### Tables that calculate

Write in the cells of a Markdown table, and move, sort or copy rows and columns, also from and to Excel. A cell that begins with `=` calculates:

- `=Limit-Remaining` or `=B2*2` in a table, `=sum(Limit)` for a column.
- `=Cards!C5` from another table in the note, `=[Note1].Cards!C5` from **a table in another note**.

### Templates

Start notes with a **template** instead of an empty page: a daily note, a meeting, a project, or your own. Type `#` and its name in any
note to insert it, or choose a day in the calendar. Dates and the name are filled in, and a preview shows the finished note while you write it.

### Whiteboard

An endless page to write and draw on, made for tablets with a stylus.

- Pen with **pressure**, highlighter, eraser, lasso, shapes, arrows, text and pictures, on blank, lined, grid or dotted paper.
- **Fingers never write:** they move and zoom the page, or do nothing. The resting hand is ignored. Without a pen, fingers can be allowed to write.
- Two devices can work on the same board, and the lines of both are kept.
- Boards are saved as `.excalidraw` files, and can be exported as a picture or PDF.
- Put **notes and PDFs on the board** as cards that open them.
- **Ask your AI about the board**, or a part of it, together with those notes and PDFs: find connections or gaps, or turn it into a document.
- **Search in handwriting**, if you turn it on: your AI reads what you wrote, and search finds it.

![A whiteboard with shapes, arrows and handwriting](docs/screenshots/whiteboard.webp)

### Research and cite

Open a PDF or a saved web page next to a note. Select a passage and press **Quote**: it goes into the note with a **link back to the
exact place**, and is highlighted in the source. A click on either one leads to the other.

![A PDF with a highlighted passage, and beside it the note with the quote and its source](docs/screenshots/cite.webp)

### Your own AI

Summarize, find action items, suggest tags, fix spelling, or rewrite with your own instruction. **You see every change first**, as added
and removed lines, and nothing is saved until you accept it.

Works with **Anthropic, OpenAI, Gemini**, or a local model with **Ollama** or **LM Studio**. The admin provides one key for all, or
everyone adds their own.

![A summary by the AI, shown as added lines with the buttons Accept and Reject](docs/screenshots/ai.webp)

In the **AI chat** you ask questions about your notes. The answers link to the notes they come from, and you can see which notes were
sent. Tell it what to do, such as "Plan my trip to Rome in May", and it proposes **notes, tasks, habits and changes of them** as cards. Nothing happens
until you accept, and one *Undo* takes everything back.

![The AI chat answers a question and links to two notes](docs/screenshots/chat.webp)

![The AI proposes a note, a task, a habit and a tick as cards with the button Accept](docs/screenshots/agent.webp)

### Live updates

- Notes, boards and folders change on all your open devices within about a second.
- When you type in the same note on two devices, both texts are brought together word by word.
- What could not be saved without a connection is saved and merged when it is back, as long as the page stays open.

### And more

Click on a line to open it. Every detail is in the [full list of features](finished-features.md).

<details>
<summary><b>Editor and reading view</b>: live preview, callouts, tasks, themes</summary>

- **Live preview:** the Markdown signs disappear except where your cursor is. A source mode is there too.
- **Code:** paste Python, C#, SQL and 20 other languages, and it becomes a code block in the right colours.
- `[[` suggests your notes while you type. Paste or drop an image to add it.
- The **reading view** shows embedded notes and images, callouts, tasks, tables, `==highlights==` and tags.
- **Your own icons** for the app and for folders.
- **Your own keyboard shortcuts** for every command, also those of plugins. Hold Alt to see them all.
- **Tiles and workspaces** with the keyboard, as in Hyprland: Alt + Enter opens a note in a new tile, Alt + 1 to 9 switch workspaces. Drag a tile by its bar to move it; on a phone, hold it first.
- Tabs, and an icon bar and a sidebar on each side: drag the tools to where you want them, or swap the sides. Dark and light theme, and an accent colour of your choice.

![A note in reading view, with fields, a picture, a callout and tasks, in the light theme](docs/screenshots/reading.webp)

</details>

<details>
<summary><b>Writing on PDFs</b>: the same pen, on the pages of a PDF</summary>

The same pen writes on the pages of a PDF. The PDF itself is never changed, because the ink is kept in a file beside it. To send or
print the result, save it as a normal PDF with the handwriting in it.

![A PDF with a highlighted line and notes drawn with a pen](docs/screenshots/pdf-ink.webp)

</details>

<details>
<summary><b>Web clipper</b>: keep an article, or the whole page with its design</summary>

Paste an address, and choose what to keep:

- **Article:** the text and images as a note, without menus and ads.
- **Full page:** the page with its own design in one file, which still opens when the site is gone.
- **Live view:** the real site inside the app, with a saved copy for when it is down.

![A saved web page with its own design, and the switch between the saved copy and the live site](docs/screenshots/saved-page.webp)

</details>

<details>
<summary><b>Voice notes</b>: speak, and get the text in your note</summary>

Record while you go on working, and get the text in your note. The speech model (Whisper) **runs on your server**, so the
sound goes to no other company. Speakers can be told apart, and with an AI set up you also get takeaways and action items.

![Recording a voice note while a meeting note is open](docs/screenshots/voice.webp)

</details>

<details>
<summary><b>Version history</b>: see and restore how a note was</summary>

Drag a slider to see a note as it was, or what has changed since. Any version can be restored, and the text it replaces is kept too.

![The version slider above a note, with the changed lines in red and green](docs/screenshots/history.webp)

</details>

<details>
<summary><b>Encrypted locked folders</b>: files that even the server cannot read</summary>

Lock a folder with a passphrase, and its files are encrypted **in your browser** (XChaCha20-Poly1305). The server, its database and
a linked GitHub repository only get the encrypted files. File names, sizes and dates stay visible.

> [!WARNING]
> Nobody can recover the files of a locked folder when its passphrase is forgotten.

![Locking a folder with a passphrase](docs/screenshots/lock.webp)

</details>

<details>
<summary><b>Public sharing</b>: a note or a whole folder as a web page</summary>

Turn a note, or a folder with everything in it, into a read-only web page, open to anyone with the link or protected with a password. Only this and the images in it can
be seen, and you can end the link at any time.

![A shared note as visitors see it](docs/screenshots/share.webp)

</details>

<details>
<summary><b>GitHub sync and linked servers</b>: keep copies in step</summary>

- **GitHub sync:** link a vault to a repository, in both directions. It works together with the Obsidian Git plugin, so the same notes
  open in Obsidian on your laptop. [Setting it up](docs/integrations.md#github-sync)
- **Linked servers:** keep two or more Quanta servers in step, for example one at home and one in the cloud, with all accounts and
  vaults. [Setting it up](docs/integrations.md#linked-servers)

If a note changed on both sides, both versions are kept.

![Linking another Quanta server in the settings](docs/screenshots/servers.webp)

</details>

<details>
<summary><b>API documentation</b>: every route, to browse and try</summary>

The server describes its own API: an OpenAPI file at `/api/openapi/v1.json` and a **Swagger UI** at `/api/docs` to browse and try every
route, grouped by feature. The UI ships its own files, so it works without internet. `ApiDocs__Enabled=false` hides both.

</details>

<details>
<summary><b>Connected AI apps</b>: use Claude Code, Codex or the Claude app as your agent</summary>

Quanta is an [MCP](https://modelcontextprotocol.io) server: **Claude Code** and **Codex** on your computer, the **Claude** app,
**Cursor** and others can search and read a vault with the subscription you have there. They can propose notes, tasks, habits and edits, which wait until
you accept them. Each key opens one vault.
[How to connect an app](docs/integrations.md#connected-ai-apps)

![Connecting Claude Code in the settings](docs/screenshots/apps.webp)

</details>

<details>
<summary><b>Community plugins</b>: from Obsidian's directory</summary>

Browse Obsidian's plugin directory and install a plugin with one click. It runs in the browser, on a rebuilt version of Obsidian's
plugin API. Plugins that need the desktop app do not work. Calendar, Natural Language Dates, Admonition and Reading Time
have been tried and do. [What plugins can use](docs/integrations.md#community-plugins)

</details>

<details>
<summary><b>Accounts and administration</b>: users, storage and a switch for every larger feature</summary>

- Each user has their own vaults, which no other user can open. Sign-ups can be closed.
- **Export and import:** save your vaults as one zip file, and add vaults from one, also from Obsidian.
- **Demo accounts**, if you want them: visitors try the app with a vault of examples, which is deleted after 24 hours.
- The admin sees users, storage and versions, and can disable accounts or reset passwords.
- **Storage limit per user:** set how much each account may store — a server-wide default or a limit for one person. Everyone sees how much
  they have used in the side panel, with the size of each vault; with no limit it just shows the size.
- **Every larger feature has a switch**, so you can start small and turn on what you trust. Turning one off deletes nothing.

| Overview | Feature switches |
| --- | --- |
| ![The admin's overview with users, vaults and storage](docs/screenshots/admin.webp) | ![Switches for each feature in the server settings](docs/screenshots/features.webp) |

</details>

## How it compares

Each of these is a good app. This is where they differ:

| | **Quanta** | **Obsidian** | **Notion** | **Joplin** |
| --- | --- | --- | --- | --- |
| Where notes are kept | On your server | As files on your devices | In Notion's cloud | On your devices |
| Sync between devices | Included | [Paid add-on](https://obsidian.md/pricing), or your own solution | Included | Through a cloud you choose, or your own server |
| Works without a connection | **No** | Yes | [In its apps](https://www.notion.com/help/use-pages-offline), for downloaded pages | Yes |
| In the browser | Yes | No | Yes | [Yes](https://joplinapp.org/help/apps/web) |
| Apps | Android | PC, Android, iPhone, iPad | PC, Android, iPhone, iPad | PC, Android, iPhone, iPad |
| End-to-end encryption | For the folders you lock | [With its paid sync](https://obsidian.md/sync) | No | Can be turned on |
| Source code | [Open, AGPLv3](LICENSE) | Closed | Closed | [Open, AGPL](https://github.com/laurent22/joplin/blob/dev/LICENSE) |

**Choose another one if** you often work without a connection, need an iPhone app, or want an app that many people have used for years:
Quanta is young. **Choose Quanta if** you want everything on your own server, in any browser, with a pen and an AI of your choice.

<sub>Checked in December 2026. If something is no longer right, please open an issue.</sub>

## Android app

**[Download quanta.apk](https://github.com/cloudcodes-uk/Quanta-Vault/raw/main/android/quanta.apk)** for Android 8 and newer, including
Huawei tablets. Open it on the device, allow the installation, and enter your server's address, email and password. After that it opens
your notes straight away, or after your **fingerprint** if you turn that on in *Settings → Account*.

It needs a connection to your server. On other phones and tablets, use the browser and *Add to home screen*. The pictures show Quanta
at the size of a phone.

| Files | A note | Whiteboard |
| --- | --- | --- |
| <img src="docs/screenshots/phone-files.webp" alt="The list of files on a phone" width="250"> | <img src="docs/screenshots/phone-note.webp" alt="A note on a phone" width="250"> | <img src="docs/screenshots/phone-board.webp" alt="A whiteboard on a phone" width="250"> |

## Documentation

| | |
| --- | --- |
| [Deployment](docs/deployment.md) | SQLite and PostgreSQL examples, first start, all settings |
| [Integrations](docs/integrations.md) | GitHub sync, linked servers, AI and local models, voice notes, connected AI apps, plugins, Android app |
| [Development](docs/development.md) | Running it locally, tests, database migrations, data model, API |
| [Finished features](finished-features.md) | Every feature in detail, with its limits |
| [Future features](future-features.md) | What may come next |
| [Brand](docs/brand.md) | Logo and colours |

## Built with

[Next.js](https://nextjs.org) 16, React 19 and [CodeMirror](https://codemirror.net) 6 in the browser;
[ASP.NET Core](https://dotnet.microsoft.com/apps/aspnet) on .NET 11 with EF Core on the server; SQLite or PostgreSQL for the data.
Whiteboards use [Excalidraw](https://github.com/excalidraw/excalidraw), and PDFs [PDF.js](https://mozilla.github.io/pdf.js/). The way notes
are kept in a database takes ideas from [Trilium](https://github.com/TriliumNext/trilium).

## Licence

Quanta is free software under the [GNU Affero General Public License v3.0](LICENSE). You may use, study, change and share it.
Because it is the *Affero* GPL, if you run a changed version as a service others reach over a network, you must also offer those
users the source of your version. Copyright © 2027 [CloudCodes](https://cloudcodes.uk).

## Good to know

- Quanta was called *Notes Vault* before. The container in the examples and some settings still have the name `notes-vault`, so
  existing servers update as usual.
- Quanta is an independent project and is not connected with Obsidian.
- The notes in the pictures and the demo are made up, and the AI's answers in them are examples.
- The demo shows the real app at the size of a PC, a tablet and a phone. Waiting times are cut, and the frames around the devices are drawn.

<p align="center"><sub>Developed by <a href="https://cloudcodes.uk">CloudCodes</a></sub></p>
