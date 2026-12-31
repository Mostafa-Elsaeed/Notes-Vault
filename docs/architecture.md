# Architecture

How the parts fit together and where to find them. Rules are in [CLAUDE.md](../CLAUDE.md), routes and tables in [development.md](development.md).

- [The big picture](#the-big-picture)
- [Feature map](#feature-map)
- [How a change travels](#how-a-change-travels)
- [Sync engines](#sync-engines)
- [Frontend state](#frontend-state)
- [Boundaries](#boundaries)
- [Patterns in use](#patterns-in-use)

## The big picture

```
Browser / Android WebView ──> ASP.NET Core :3000 (web app as plain files, API under /api) ──> SQLite or PostgreSQL
        │                                                      ├─ background: GitHub sync, server sync, voice worker
        └─ VaultStore: the whole tree and all Markdown         └─ separate process: Whisper transcription
           of the open vault in memory
```

- The browser talks to one origin only, so the login cookie can be `SameSite=Strict` and no CORS is needed.
- **Everything is a file in a vault**: notes, whiteboards (`.excalidraw`), ink on PDFs (`Paper.pdf.ink`), plugins, settings (`.obsidian/`),
  folder locks (`.locked.json`). So sync, history and live updates work for new kinds of content by themselves.
- The image has no Node.js. Next.js only builds the web app (`output: "export"`), and `WebApp.cs` sends the files. So pages cannot run code on
  a server: no route handlers, no server functions, no `cookies()`. A page with a variable part in its address, like `/s/<token>`, needs a line in
  `WebApp.cs` and in the rewrites of `next.config.ts`, which stand in for it during development.

## Feature map

Backend paths are in `backend/src/NotesVault.Api/`, frontend paths in `frontend/src/` (`ws/` = `components/workspace/`).

| Feature (switch) | Backend | Frontend | Relies on |
| --- | --- | --- | --- |
| Accounts, setup, admin | `Auth/`, `Admin/` | `components/auth/`, `components/Home`, `ws/AdminSettings` | ASP.NET Core Identity |
| Demo accounts (`demo`) | `Demo/` (its vault in `Demo/Sample/`) | `auth/DemoButton`, `components/DemoBanner`, `lib/visitor` | `NotInDemo()` on every feature that costs money or reaches others |
| Files, folders, search | `Vaults/VaultService` | `lib/vault/VaultStore`, `ws/FileExplorer`, `ws/Sidebars` | |
| Export and import of vaults (`export`) | `Vaults/VaultExport` (the import uses the usual routes for files) | `lib/import/` (`zip` reads the file, `plan` compares, `run` writes), `ws/useImport`, `ws/VaultBackup` | |
| Version history (`history`) | `Vaults/VaultService` | `ws/TimeTravel`, `lib/diff` | |
| Editor, reading view | | `components/editor/`, `ws/NoteView`, `lib/markdown` | CodeMirror, marked |
| Code recognition (`codeDetection`) | | `editor/codeFormat`, `editor/codeFence`, `lib/code/` | |
| Tabs, split (`split`), tiles and workspaces (`tiling`), commands (`pullDown`) | | `ws/Workspace`, `ws/Panes`, `lib/tiles`, `ws/tiling`, `ws/TileDrag` (moving a tile by its bar), `ws/Prompt` (`lib/prompt` says what the text means; `ws/PromptBox` is the window, `ws/promptTasks` and `ws/promptFiles` what can be done with tasks, habits, files and tiles; `lib/promptOwn` and `ws/promptOwn` are its favourites, short names and what it learned, `promptOwn`; `ws/promptLayouts` its kept layouts, `ws/promptCommands` commands that ask for something, `lib/answers` days and units, `lib/vault/undo` with `ws/useUndo` takes back what it did), `ws/usePullDown` | |
| Order of icons and panels (`arrangeTools`) | | `lib/tools`, `ws/tools`, `ws/ToolSettings`, `ws/Sidebars`, `ws/useCardDrag` | Settings of the device |
| Commands and their keys (`shortcuts`) | | `lib/shortcuts`, `ws/useShortcuts`, `ws/commands`, `ws/ShortcutSettings`, `ws/CheatSheet`, `lib/holdKey`, `editor/markdownFormat` | Settings of the device |
| Google, Outlook and other calendars (`calendars`) | `Calendars/` (`CalendarReader` works out the events with Ical.Net, `CalendarService` keeps the addresses). `Calendars/Accounts/` is for connected accounts: `CalendarProvider` is what `GoogleCalendars` and `MicrosoftCalendars` have in common, `CalendarApps` the registrations of the server, `CalendarAccounts` signing in and the tokens, `AccountEvents` reading and changing | `lib/calendar/events`, `lib/calendar/feeds`, `lib/calendar/editing`, `ws/OtherEvents`, `ws/EventDialogs`, `ws/CalendarSettings`, `ws/ConnectedAccounts`, `ws/AdminCalendars`, `auth/CalendarReturn` (where the browser comes back to) | Calendar, tasks' calendar; `PublicWeb` of the clipper |
| Calendar (`calendar`), notes of days and months | | `lib/calendar/`, `lib/periodNotes`, `lib/days`, `ws/Calendar`, `ui/Month`, `ws/TaskCalendar` and `ws/TaskHours` (month, week and day of the tasks; `lib/calendar/hours` places things on a day) | Properties, tasks, voice notes |
| Templates (`templates`) | | `lib/templates`, `lib/templateExamples`, `ws/TemplateDialogs`, `ws/TemplatesView`, `ws/TemplateBar`, `editor/templateCompletion` | Daily notes, calendar |
| Tables while writing (`tables`), formulas (`formulas`) | | `lib/tables`, `lib/tableChanges`, `lib/formulas`, `lib/tableNames`, `lib/vault/followCells` (formulas in other notes go along with moved cells), `lib/otherNotes` (tables of other notes; what is locked stays in its folder), `editor/tables`, `editor/formulaHelp`, `lib/cardDrag` (moves cards, tabs, tools, rows and columns), `renderInline` in `lib/markdown` | Live preview, NoteView |
| Tasks (`tasks`) | | `lib/tasks/`, `ws/TasksView`, `ws/TaskBoard`, `ws/TaskCalendar`, `ws/TaskAdd` (`ws/useQuickAdd` reads and saves what is written, for the command prompt, too; `ws/useAddHere` opens it in a column or on a day; `ws/useAddText` holds its text, `ws/AddPicker` the choices of its buttons, `lib/tasks/expression` writes the symbols, `lib/tasks/sentence` says it in plain words, in a note with `ws/TaskSays`), `components/ui/TimePicker` and `DayPicker` (in `ui/Popover`, for any time or day), `ws/TaskSide`, `ws/TaskDetail`, `ws/TaskList`, `ws/TaskPage` (the frame of the page, for the habits, too), `ws/useTaskItems` (the tasks and the habits, apart), `ws/TaskSettings` (keeps the files of the lists right), `lib/tasks/length` (lengths of time, for reminders and repeats), `lib/tasks/repeat` with `ws/RepeatSelect` (for tasks and habits), `lib/tasks/fields` (`!Priority:High` in text) with `editor/taskFields` (its labels), `editor/taskHead` (first line of a task's note), `editor/taskSymbols` with `lib/tasks/symbols` (symbols in any note), `editor/tick` with `lib/tasks/repeat` (rules), `finish` (what a tick does) and `doneDays`, `lib/symbolGuide` with `ws/SymbolGuide` (Settings → Symbols), `ws/TaskDialogs`, `lib/viewTab` | Boxes in notes, `lib/vault/edit` |
| Habits (`habits`) | | `ws/HabitsPage`, `ws/HabitTable`, `ws/HabitViews` (the list, the board and the calendar), `ws/HabitToday` (what they share), `lib/tasks/habits`, `lib/tasks/habitPlaces` (routines, areas and the last days), `lib/tasks/lists` (the folders of both kinds of lists; the id of a list of habits starts with `:`), `lib/tasks/oldHabits` (takes them out of `Tasks/Habits`, once), `lib/tasks/doneDays` | The files of Tasks, but not its switch |
| Prayer times (`prayers`) | | `lib/prayers/`: `times` (from the place of the sun), `places` (countries, cities, usual methods), `habits` (adds them, writes the time of the day), `reminders` (those before a prayer); `ws/PrayerSettings`, `TaskKeeper` in `ws/TaskSettings` | Habits, Reminders (a time for each day) |
| Focus timer (`focus`) | | `lib/focus/` (`timer` counts, `store` keeps it in the browser, `work` writes the time into the note), `lib/tasks/spent`, `ws/FocusTimer` | Tasks or Habits; Reminders send its notifications |
| Reminders (`reminders`) | `Reminders/` | `lib/tasks/reminders`, `lib/push`, `lib/opened`, `ws/Reminders`, `public/sw.js` | Tasks or Habits; `android/` sets its own alarms |
| Missed tasks and habits (`missed`) | | `lib/tasks/missed` (what was missed), `lib/tasks/missedStore` (what was put away), `ws/Missed` | Tasks or Habits |
| Icons of folders (`folderIcons`) | | `lib/folderIcons`, `components/ui/icons`, `components/ui/IconPicker`, `ws/FolderIcon` | `VaultStore.rename` takes them along; lists of tasks show them |
| Own icons (`ownIcons`) | | `lib/ownIcons`, `components/ui/appIcons` (every icon of the app itself, so nothing else imports from `lucide-react`; ESLint checks it), `ws/IconSettings` | The same on all devices of a user (`lib/preferences`, `Preferences/`), and also in `lib/settings` |
| Locked folders (`lockedFolders`) | `Vaults/LockedFolder` (recognises, refuses) | `lib/vault/crypto`, `ws/FolderLock` | Every feature that reads content |
| Whiteboards (`whiteboards`) | `Vaults/Whiteboard` (text for search) | `lib/board/`, `ws/Board`, `ws/BoardView`, `ws/InkTools` | Excalidraw |
| PDFs, ink (`pdfInk`), export (`pdfExport`) | | `lib/pdf/`, `ws/PdfView`, `ws/PdfInk` | PDF.js, `lib/board/penInput` (pen, fingers and the writing hand, the same as on whiteboards) |
| Research and cite (`citing`) | | `lib/cite/`, `ws/Passages`, `ws/passages` | Clipper, PDFs, split |
| Web clipper (`clipper`) | `Clipper/` | `lib/clip/`, `ws/ClipDialog`, `ws/PageView` | |
| AI actions (`ai`), chat (`chat`) | `Ai/` | `lib/ai`, `lib/chat`, `lib/noteSearch`, `ws/Ai`, `ws/ChatView` | Diff review |
| AI agent (`agent`) | `Ai/AiPrompts` (what it can write), `Mcp/TaskTools`, `Mcp/TaskReader` (for connected apps) | `lib/agent/`: `actions` (reads what the AI wrote), `plan` (what that would do, checked), `knows` (what is sent), `connect`; `ws/useAgent`, `ws/ProposedActions` | AI chat, connected apps, `lib/tasks/`, undo |
| Handwriting search (`handwritingSearch`) | `Handwriting/` | `lib/handwriting/` | AI with pictures, boards, ink |
| AI on whiteboards (`boardAi`) | `Ai/AiPrompts.BuildBoard`, `Ai/AiPicture` | `lib/board/material` (what is sent), `readFiles`, `picture`, `links` and `cards` (files on a board, also without AI), `ws/BoardAi`, `ws/BoardFiles`, `ws/useBoardCards` | AI, boards, `lib/pdf/text`; `lib/vault/followLinks` keeps the cards right |
| Connected AI apps (`mcp`) | `Mcp/` | `ws/ConnectedApps`, `lib/suggestions` | Vault search, diff review, agent |
| Voice notes (`voice`) | `Voice/` | `lib/voice/`, `ws/Voice` | AI for summaries |
| Public sharing (`sharing`) | `Sharing/` | `app/s`, `ws/Sharing`, `lib/publicVault` | `lib/markdown` |
| Live updates (`live`) | `Live/` | `lib/vault/live`, `lib/merge` | `SaveChanges` interceptor |
| Community plugins (`plugins`) | `Plugins/` (download only) | `lib/plugins/`, `ws/plugins` | |
| GitHub sync (`github`) | `GitHub/` | `lib/githubSync`, `ws/GitHubSettings` | |
| Linked servers (`peers`) | `Peers/` | `lib/peerSync`, `lib/peerLinks`, `ws/PeerSettings`, `ws/PeerButton`, `ws/KeptFiles`, `auth/LinkSetup` | Sync stamps, tombstones |
| Android app | | `lib/androidApp` | `android/`: sign-in, fingerprint, downloads, reminders |

**Parts to use again:** `components/ui/` has the building blocks without knowledge of the app (buttons, fields, lists to choose from), each with its
styles beside it (`Button.tsx`, `Button.module.css`). `components/site/` is the frame of the pages before signing in, `components/auth/` their forms.
Backend: `PeriodicWorker` for work at an interval, `AddPerMinuteLimit` for limits, `RequireFeature` and `NotInDemo` for endpoints.

## How a change travels

1. The editor gives text to `SaveQueue`: it waits 600 ms and saves one at a time per file.
2. `VaultStore.modify` sends it with `expectedVersion`. A stale version gets **409**; then the texts are merged (`lib/merge`, or `mergeBoards`) and sent again.
3. `VaultService.WriteTextAsync` checks owner, path and lock, keeps a revision, and calls `SaveChanges`.
4. `NotesDbContext` stamps the row (`SyncStamp`, `SyncSource`) or writes a tombstone. `VaultFeedInterceptor` announces the change.
5. Other open apps get it from `GET /changes` (one JSON object per line) and take it into their `VaultStore`; open editors merge it in.

In a locked folder, step 2 encrypts first, so the server only ever has encrypted text.

## Sync engines

Both compare three states: here, there, and the **base** they last agreed on. Changed on both sides: both versions are kept (`Name (conflict …)`).
An edit wins over a delete.

**GitHub** (`GitHubSyncService`): per vault; base in `github_synced_files`; one commit that only fast-forwards.

**Linked servers** (`Peers/`): whole servers, the same ids everywhere.

| File | Task |
| --- | --- |
| `PeerSyncService`, `PeerSyncRun` | The *outgoing* end (it was given the key) does all the work: when to sync, and one run with its steps pull, push and compare |
| `PeerResponder` | The *incoming* end (it issued the key) only answers |
| `PeerClient` | The requests to the other server, split when they are too large. `PeerClients` opens one for a link |
| `PeerLinkService`, `PeerIdentity` | What an admin does with links; the id and name of this server |
| `PeerBases` | What both ends last agreed on, and the direction of a link |
| `PeerFeed` | Pages of changed rows since a stamp. Folders come before their files, deleted files before their folders |
| `PeerApplier` | Applies a change for two-way sync |
| `PeerMirror` | The same class, for the receiving server of one-way sync: held local changes, revert |
| `KeptFiles` | What one-way sync removed, for 30 days |
| `PeerRequests`, `PeerSyncJobs` | What the incoming end wants, picked up with `/news` every 20 seconds; syncs that run on their own |

Tables go in the order users, vaults, entries, deletes. Every step can run twice without harm: changes are read again two minutes back.
An account or a vault that was changed here since the last sync does not go back to what is read again (`PeerApplier.IsOutdatedAsync`).
The direction is enforced by the sending server, not only by the receiving one.

## Frontend state

- `VaultStore`: files, note texts, links and tags of the open vault. React follows it with `useSyncExternalStore`; plugins with Obsidian's events.
- `Workspace.tsx` puts the main screen together and offers it as `useWorkspace()`. What it can do is in groups beside it: `tabActions`,
  `fileActions`, `entryActions` (move, delete), `quoteActions`, `pdfActions`, `appCommands`, all built from one `ActionCore`. State has hooks:
  `useVaultLayout` (tabs and sidebars), `useDrawers` (small screens), `usePluginHost`, `useNotices`. How files are saved is in `lib/vault/saves`.
- Small stores as modules (`lib/features`, `lib/settings`, `lib/ai`, `lib/peerLinks` …): a value, listeners, and a `use…` hook. Follow this form for new shared state.
- `localStorage` has settings per device and the layout per vault. Own icons, shortcuts, the order of the tools, the favourites of the command prompt and what a user has turned off (`turnOwn` in `lib/features`) are also on the server (`user_preferences`), one row for each: `lib/preferences` keeps both the same, and what was changed without a network is sent later. Nothing that matters is stored only there.

## Boundaries

- `lib/` never imports from `components/`.
- Endpoints only translate HTTP: user id, feature switch, call one service. Rules belong to services.
- Features may use `Vaults` and `Admin` (settings, switches). They should not use each other, except `Ai` where the map says so.
- External systems are reached through named `HttpClient`s, which the tests replace (`FakeGitHub`, `FakeAi`, `FakeWeb`, `FakeSpeech`).

## Patterns in use

| Pattern | Where |
| --- | --- |
| Vertical slices | A folder per backend feature with `Add…()` and `Map…()` extension methods |
| Service layer over EF Core, no repositories | `VaultService`, `ShareService` … `DbContext` is the unit of work |
| Interceptor / observer | `VaultFeedInterceptor` → `VaultFeed` → open apps; `VaultStore` events |
| Optimistic concurrency | `VaultEntry.Version` + `expectedVersion` |
| Three-way merge with a stored base | `lib/merge`, GitHub sync, server sync |
| Outbox-like change log | `SyncStamp` + `SyncTombstone` + cursors per link |
| Adapter | `lib/plugins/obsidian.ts` shows the app as Obsidian; `lib/androidApp` |
| Strategy, with one interface | `ISpeechEngine` |
| Endpoint filter as a guard | `RequireFeature` |
| Background worker with a queue | `VoiceWorker` + `VoiceQueue` |
