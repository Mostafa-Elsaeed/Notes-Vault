<h1 align="center"><img src="docs/quanta.svg" alt="Quanta: the networked note architecture" width="720"></h1>

**Quanta is a self-hosted, multi-user markdown knowledge base inspired by [Obsidian](https://obsidian.md).**

It runs on your own server and opens in any browser, or as an Android app. Your notes stay plain Markdown with `[[links]]`
and `#tags`. Around them are the tools you would otherwise need several apps for: a whiteboard for a stylus, a PDF reader,
a web clipper, voice notes, and an AI that you choose yourself, which can also run on your own machine.

[![Tests and image](https://github.com/Mostafa-Elsaeed/Notes-Vault/actions/workflows/docker.yml/badge.svg?branch=main)](https://github.com/Mostafa-Elsaeed/Notes-Vault/actions/workflows/docker.yml)

**[Quick start](#quick-start)** · **[Features](#features)** · **[Android app](#android-app)** · **[Documentation](#documentation)** · **[Download the APK](https://github.com/Mostafa-Elsaeed/Notes-Vault/raw/main/android/quanta.apk)**

![The workspace: files on the left, a note in the editor, its backlinks on the right](docs/screenshots/workspace.webp)

## Why Quanta

- **Your data, your server.** One Docker container, with SQLite or PostgreSQL. It runs on a small VPS or a Raspberry Pi.
- **For several people.** Everyone has their own account and vaults. An admin manages users and decides which features are on.
- **On every device at once.** A change appears on your other devices within about a second, and typing on two of them is merged.
- **No lock-in.** Notes are Markdown, boards are Excalidraw files, and a vault can sync with a GitHub repository that Obsidian opens too.
- **Private where it matters.** Folders can be encrypted in the browser, so that the server never sees their text.

## Quick start

You need a server with [Docker](https://docs.docker.com/get-docker/). Save this as `docker-compose.yml` in an empty folder:

```yaml
services:
  notes-vault:
    image: ghcr.io/mostafa-elsaeed/notes-vault:latest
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

Open `http://<server>:3000`, paste the token, and choose the admin's email and password.
From then on, everyone signs in here:

<p align="center"><img src="docs/screenshots/login.webp" alt="The sign-in page" width="560"></p>

To update: `docker compose pull && docker compose up -d`.

> [!TIP]
> Put the server behind an HTTPS reverse proxy before you use it over the internet, and set `Auth__SecureCookie=true`. Browsers
> allow the microphone for voice notes only over HTTPS. PostgreSQL and all settings are in [docs/deployment.md](docs/deployment.md).

## Features

| Write | Collect | Organise | Connect and run |
| --- | --- | --- | --- |
| [Editor and reading view](#editor-and-reading-view) | [Research and cite](#research-and-cite) | [Links and search](#links-and-search) | [Live updates](#live-updates) |
| [Whiteboard](#whiteboard) | [Web clipper](#web-clipper) | [Supertags and views](#supertags-and-views) | [Public sharing](#public-sharing) |
| [Writing on PDFs](#writing-on-pdfs) | [Voice notes](#voice-notes) | [Version history](#version-history) | [GitHub sync and linked servers](#github-sync-and-linked-servers) |
| [AI on a note](#ai-on-a-note) | [AI chat](#ai-chat) | [Encrypted locked folders](#encrypted-locked-folders) | [Accounts and administration](#accounts-and-administration) |

Two more extend it: [connected AI apps](#connected-ai-apps) and [community plugins](#community-plugins). Every detail is in the
[full list of features](finished-features.md).

### Editor and reading view

- **Live preview:** the Markdown signs disappear except where your cursor is. A source mode is there too.
- `[[` suggests your notes while you type. Paste or drop an image to add it.
- The **reading view** shows embedded notes and images, callouts, tasks, tables, `==highlights==` and tags.
- Tabs, two sidebars you can resize, dark and light theme, and an accent colour of your choice.

![A note in reading view, with fields, a picture, a callout and tasks, in the light theme](docs/screenshots/reading.webp)

### Links and search

- **Backlinks**, also for mentions that are not linked yet, outgoing links, an outline and a list of tags beside each note.
- Links find their note the way Obsidian does. A click on a link without a note creates it.
- **Full-text search** in names and contents, and a quick switcher (<kbd>Ctrl</kbd> <kbd>O</kbd>).
- The **command palette** (<kbd>Ctrl</kbd> <kbd>P</kbd>) runs everything. On a touch screen, pull a note down from its top.

![The command palette with its keyboard shortcuts](docs/screenshots/palette.webp)

### Supertags and views

Give a tag like `#book` or `#project` its own **fields**, such as status, rating and due date. All of its notes then open together
as a table, a board, a calendar or a gallery. Cards can be dragged to another column or day, and every value stays a plain
property at the top of its note.

| Board | Gallery |
| --- | --- |
| ![Books on a board with the columns To read, Reading and Read](docs/screenshots/tags-board.webp) | ![Books as a gallery with their covers](docs/screenshots/tags-gallery.webp) |
| **Table** | **Calendar** |
| ![Books in a table where every field can be changed](docs/screenshots/tags-table.webp) | ![Books in a calendar, on the day they were finished](docs/screenshots/tags-calendar.webp) |

### Whiteboard

An endless page to write and draw on, made for tablets with a stylus.

- Pen with **pressure**, highlighter, eraser, lasso, shapes, arrows, text and pictures, on blank, lined, grid or dotted paper.
- **Fingers never write:** they move and zoom the page, or do nothing. The resting hand is ignored. Without a pen, fingers can be allowed to write.
- Two devices can work on the same board, and the lines of both are kept.
- Boards are saved as `.excalidraw` files, and can be exported as a picture or PDF.
- **Search in handwriting**, if you turn it on: your AI reads what you wrote, and search finds it.

![A whiteboard with shapes, arrows and handwriting](docs/screenshots/whiteboard.webp)

### Writing on PDFs

The same pen writes on the pages of a PDF. The PDF itself is never changed, because the ink is kept in a file beside it. To send or
print the result, save it as a normal PDF with the handwriting in it.

![A PDF with a highlighted line and notes drawn with a pen](docs/screenshots/pdf-ink.webp)

### Research and cite

Open a PDF or a saved web page next to a note. Select a passage and press **Quote**: it goes into the note with a **link back to the
exact place**, and is highlighted in the source. A click on either one leads to the other.

![A PDF with a highlighted passage, and beside it the note with the quote and its source](docs/screenshots/cite.webp)

### Web clipper

Paste an address, and choose what to keep:

- **Article:** the text and images as a note, without menus and ads.
- **Full page:** the page with its own design in one file, which still opens when the site is gone.
- **Live view:** the real site inside the app, with a saved copy for when it is down.

![A saved web page with its own design, and the switch between the saved copy and the live site](docs/screenshots/saved-page.webp)

### Voice notes

Record while you go on working, and get the text in your note. The speech model (Whisper) **runs on your server**, so the
sound goes to no other company. Speakers can be told apart, and with an AI set up you also get takeaways and action items.

![Recording a voice note while a meeting note is open](docs/screenshots/voice.webp)

### AI on a note

Summarize, find action items, suggest tags, fix spelling, or rewrite with your own instruction. **You see every change first**, as added
and removed lines, and nothing is saved until you accept it.

Works with **Anthropic, OpenAI, Gemini**, or a local model with **Ollama** or **LM Studio**. The admin provides one key for all, or
everyone adds their own.

![A summary by the AI, shown as added lines with the buttons Accept and Reject](docs/screenshots/ai.webp)

### AI chat

Ask questions about your notes in the sidebar. The answers link to the notes they come from, and you can see which notes were sent.
The chat cannot change anything.

![The AI chat answers a question and links to two notes](docs/screenshots/chat.webp)

### Connected AI apps

Quanta is an [MCP](https://modelcontextprotocol.io) server: **Claude**, **Claude Code**, **Cursor** and others can search and read a
vault with the subscription you have there. They can suggest edits, which wait until you accept them. Each key opens one vault.
[How to connect an app](docs/integrations.md#connected-ai-apps)

![Creating a key for a connected AI app](docs/screenshots/apps.webp)

### Version history

Drag a slider to see a note as it was, or what has changed since. Any version can be restored, and the text it replaces is kept too.

![The version slider above a note, with the changed lines in red and green](docs/screenshots/history.webp)

### Encrypted locked folders

Lock a folder with a passphrase, and its files are encrypted **in your browser** (XChaCha20-Poly1305). The server, its database and
a linked GitHub repository only get the encrypted files. File names, sizes and dates stay visible.

> [!WARNING]
> Nobody can recover the files of a locked folder when its passphrase is forgotten.

![Locking a folder with a passphrase](docs/screenshots/lock.webp)

### Live updates

- Notes, boards and folders change on all your open devices within about a second.
- When you type in the same note on two devices, both texts are brought together word by word.
- What could not be saved without a connection is saved and merged when it is back, as long as the page stays open.

### Public sharing

Turn one note into a read-only web page, open to anyone with the link or protected with a password. Only this note and its images can
be seen, and you can end the link at any time.

![A shared note as visitors see it](docs/screenshots/share.webp)

### GitHub sync and linked servers

- **GitHub sync:** link a vault to a repository, in both directions. It works together with the Obsidian Git plugin, so the same notes
  open in Obsidian on your laptop. [Setting it up](docs/integrations.md#github-sync)
- **Linked servers:** keep two or more Quanta servers in step, for example one at home and one in the cloud, with all accounts and
  vaults. [Setting it up](docs/integrations.md#linked-servers)

If a note changed on both sides, both versions are kept.

![Linking another Quanta server in the settings](docs/screenshots/servers.webp)

### Community plugins

Browse Obsidian's plugin directory and install a plugin with one click. It runs in the browser, on a rebuilt version of Obsidian's
plugin API. Plugins that need the desktop app do not work. Calendar, Natural Language Dates, Admonition and Reading Time
have been tried and do. [What plugins can use](docs/integrations.md#community-plugins)

### Accounts and administration

- Each user has their own vaults, which no other user can open. Sign-ups can be closed.
- The admin sees users, storage and versions, and can disable accounts or reset passwords.
- **Every larger feature has a switch**, so you can start small and turn on what you trust. Turning one off deletes nothing.

| Overview | Feature switches |
| --- | --- |
| ![The admin's overview with users, vaults and storage](docs/screenshots/admin.webp) | ![Switches for each feature in the server settings](docs/screenshots/features.webp) |

## Android app

**[Download quanta.apk](https://github.com/Mostafa-Elsaeed/Notes-Vault/raw/main/android/quanta.apk)** for Android 8 and newer, including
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

## Good to know

- Quanta was called *Notes Vault* before. The Docker image, the repository and some settings still have the name `notes-vault`, so
  existing servers update as usual.
- Quanta is an independent project and is not connected with Obsidian.
- The notes in the pictures are made up, and the AI's answers in them are examples.
