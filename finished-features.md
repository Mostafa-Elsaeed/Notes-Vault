# Quanta: finished features

A self-hosted, multi-user note-taking app with an Obsidian-style interface. The frontend is Next.js and the backend
is ASP.NET Core with EF Core. It ships as one Docker image.

What is still to come is in [future-features.md](future-features.md).

## Accounts and security

- Register (the password is typed twice), sign in and sign out with an HttpOnly, SameSite=Strict cookie. The cookie can be HTTPS-only.
- "Keep me signed in on this device" can be switched off; the session then ends with the browser. A new password shows which rules it already meets.
- The admin can close sign-ups.
- Each user can have several vaults. Every query is limited to the signed-in owner, so another user's vault answers 404.
- **Export and import vaults:** *Settings → Account* saves all vaults, or some, as one zip file: a folder for each, with all notes, folders, attachments and the settings in `.obsidian`.
  Locked folders stay encrypted. *Settings → Vaults* exports a single one.
  - Import such a file, or the zip of an Obsidian vault. Each vault in it becomes a new one ("Notes 2" when the name is taken), goes into one that is there, or is left out.
  - Before anything is written, you see how many files are new, the same and different. For those that are different: keep both (the imported one as "Name (imported)"), keep yours,
    or take the imported one, for all or file by file. Of settings and the lists of tasks only one stays: yours, unless you choose the other.
  - Nothing is deleted. A note that is replaced stays in the version history, and a picture, PDF or settings file as "Name (before import)".
  - An import can be stopped, or lose its connection. Importing the same file again goes on with the rest, without second copies.
  - A locked folder never gets files with another key: it is added next to the one that is there. Plugins stay out unless you switch them on, because they are programs.
  - The zip is read on your device. New files keep their dates. Files over 50 MB, and those in a zip with a password, are listed as not imported.
  Obsidian can open these folders. The server sends the file while it is made, so its size does not matter. Locked folders are in it as they are stored: encrypted.
- **Order of the vaults:** drag them in the menu with the vault's name (hold with a finger or pen), or press Shift+↑/↓. Saved in the account, so it is the
  same on every device and on linked servers. New vaults come last. Belongs to the switch "Arrange tools".
- Disabled accounts are signed out within about a minute.
- Attachments are served with a sandbox Content-Security-Policy.
- Notes that the AI writes about a recording can not load anything by themselves: pictures and HTML in them become plain text.
- Converted copies of recordings that wait on the server have a limit for each user, so nobody can fill its disk.
- **Storage limit for each user:** an admin can set how much every account may store — a server-wide default under *Server settings*, or a limit
  for one person from their row in the users list (the list shows each user's usage next to it). A user's own limit overrides the default; clearing it
  goes back to the default. `Quota__DefaultBytes` sets the default at deploy time (0 = no limit, the default, so upgrading a server locks no one out).
  A write or upload that would pass the limit is refused with a clear message. Demo accounts keep their own, stricter cap.
- **Storage used, in the side panel:** a bar under the vault name shows how much the signed-in user has stored. With a limit it fills up
  and turns orange near full and red when full; with no limit it shows the size and *Unlimited*. The vault menu lists the size of each vault.
  It is the feature *Storage used* and can be turned off; turning it off only hides the bar and changes nothing about the limit.
- What works without an account, such as signing in, takes only small requests. Linked servers have to show their key before anything they send is read.
- Behind an HTTPS proxy the sign-in cookie is marked for HTTPS only, without a setting. Other sites cannot show the app in a frame; only shared notes can be shown elsewhere.

## Demo accounts

- **Demo accounts** (off at first): "Try the demo" on the sign-in page opens an account of the visitor's own at once, with a vault of
  examples: books with covers, projects, meetings, study notes and a whiteboard. It is deleted after 24 hours.
- A demo has room for 20 MB and 500 files. AI, voice notes, clipper, sharing, plugins, connected apps and GitHub do not work in it, and it is not
  synced to linked servers. At most 100 at a time and 20 new ones per minute.
- They have a switch in the server settings and an environment variable (`DEMO_ACCOUNTS`). The overview counts demos apart from users.

## First run and admin panel

- On first start the server prints a one-time **setup token** in its log. The setup page uses it to create the admin
  account, or to promote an existing account.
- Sign-ups stay closed until the admin account exists.
- Then it asks where the notes are: **start with a new vault**, or **sync with another server** and bring over its accounts,
  vaults and notes before a first vault is made here.
- **Overview**: number of users, admins, disabled accounts, vaults, files and folders, storage used, database type,
  version, uptime, and GitHub links (with how many are failing).
- **Users**: list with created and last-seen dates, vaults, files and storage per user. The admin can make or remove
  admins, disable or enable accounts, reset passwords and delete accounts. An admin cannot lock themselves out.
- **Server settings**: allow sign-ups, and a switch for each of its features, for everyone on the server: calendar, tasks, habits, prayer times, reminders, missed tasks and habits, templates, tables while writing, formulas in tables, version
  history, split view, tiles and workspaces, arranging tools, own keyboard shortcuts, research and cite, web clipper, locked folders, recognise code, pull down for commands, whiteboards, writing on PDFs,
  save as PDF, search in handwriting, AI, AI chat, AI agent, AI on whiteboards, connected AI apps, voice notes, live updates, GitHub sync, linked servers,
  public sharing, community plugins, and demo accounts.
- Turning a feature off hides it and never deletes anything: boards, keys, links and fields are there when it is turned on
  again, and locked folders can still be opened. Other open devices follow when they are looked at again.
- **Linked servers**: server-to-server sync (see below).

## Workspace (Obsidian-style)

- An icon bar at each edge, file explorer, tabs with back/forward history, resizable left and right sidebars, status bar.
- **Read and edit with the keyboard:** Alt+R shows the note to read, Alt+E to edit, with the cursor in the text.
- **Sidebars with the keyboard:** Alt+V opens or closes the left one, Alt+M the right one, and Alt+B both.
- **Arrange the tabs:** drag a tab to another place; with a finger or pen, hold it first. With the keyboard, Alt+Shift+[ and ] move the open one. Its menu has *Move left* and *Move right*, too.
- **Arrange the tools:** drag the icons of the two bars, and the panels of the two sidebars (files, search, tags, backlinks, outgoing links, outline,
  AI chat, views of plugins), to any place on either side; with a finger or pen, hold one first. Right-click one to move or hide it.
  Settings → Tools and panels is a small picture of the app: drag a tool to a side or to "Hidden", or tap it for a menu. Swap both sides, or
  reset everything (with undo). The same on all your devices.
- **Tiles and workspaces**, with the keyboard, in the manner of the window manager Hyprland. Alt + Enter opens a note in a new tile, which splits the
  active one. Alt with the arrows or H J K L goes to another tile, with Shift it swaps them. Alt + Q closes, F shows only one, S turns a split, = and -
  change the size, 0 makes all the same. Alt + 1 to 9 are workspaces with their own tabs and tiles; with Shift the tile goes along.
  Alt + / lists the keys, and everything is in the command palette. The lines between tiles can be dragged.
  **A tile moves by its bar**: drag it with the mouse, or hold it with a finger or pen, and drop it at the edge of another tile to put it there, or in the middle to swap the two.
  On a phone, the tiles go below each other, and their menu has *Move up* and *Move down*. With one tile, Alt + ←/→ still go back and
  forward. Saved per device and vault.
- **Tasks, Habits and Templates in tiles:** they are tabs like notes. The quick switcher and Alt + Enter offer them; their icons open them in a new tab (Ctrl or middle
  button) or beside what is open (right press, or hold); an empty tab has them, and so do the ⋯ menus. They are split, moved, resized and kept as any note.
- **Smart command prompt** (Alt + P): it does what is typed, with the keyboard and without another window, and shows before what Enter will do.
  - A task: `Buy milk tomorrow 6pm`, or with the symbols of tasks, `Fix door @tomorrow !high ~Home`. Enter or Tab completes a symbol that is not finished, Enter adds, Ctrl + Enter adds and goes on with another one.
  - The first word can say what it is: `task`, `habit Read every day 9pm`, `note Idea for a boat`, `today Met Omar` (a line in today's note) or `search Omar`.
  - Tasks and habits that are there: type a word of one and press Enter, and the prompt shows what can be done with it: tick it, open it, set its status, day or priority, move it, delete it.
    Or write the change: `@friday !high ~Work`, `every monday 7am`, or another text. `done` lists what can be ticked, and `delete milk` finds what to delete; it asks in the prompt, too.
  - Files: Enter opens one, Tab shows the rest (in a new tab, in a tile on the right or below, move, copy, delete, or write a new name). `rename …` and `move …` are for the open file.
  - Tiles: `Ant | Rome, Tasks` puts Ant on the left and Rome above Tasks on the right. `3 columns`, `two rows`, `grid` and `main` arrange the open tabs. `swap right`, `bigger` and the like are commands,
    and with Ctrl + Enter the prompt stays open to go on.
  - Places: a list, day or tag of the tasks, a routine or time of the habits, a section of the settings, another vault.
  - Escape, Shift + Tab, or Backspace in an empty field goes one step back.
  - Commands by the starts of their words (`tasks board`), files and pages by name, and sums (`12*3+4`), whose result Enter copies.
- **The command prompt learns** (switch *Command prompt that learns*): what was chosen for the same letters, often and lately, comes first, also in the quick switcher. Each device learns by itself.
  - Empty, it shows the favourites, the open file and what was used last. *All commands* is at the end.
  - Ctrl + K (Cmd + K on a Mac, or the arrow at the end of a row) shows everything that can be done with what is selected, and typing searches in it. Many actions have keys that work without opening it:
    Ctrl + Shift + F favourite, Ctrl + Shift + ↑/↓ arrange the favourites, Ctrl + Shift + S short name, Ctrl + Enter a new tab for a file, or tick a task or habit,
    Ctrl + Shift + Enter a tile on the right, F2 rename, Ctrl + Shift + M move, Ctrl + D delete (it asks first).
  - A short name is a word of your own, such as `td`, for a command, a file, a page, or a list or routine. Typing it puts that first.
  - Favourites and short names are the same on all devices, and follow a file that is renamed or moved.
  - The arrow up in the empty prompt brings back what was typed before, on this device.
- **More in the command prompt:**
  - *Undo:* after something was ticked, changed, moved, renamed or deleted in it, the message has a button to undo it for ten seconds. Later, type `undo`. It takes back the last one, and never overwrites a note that was changed since.
  - *Layouts:* `save this layout as Work` keeps the tiles with their notes and sizes; typing `Work` brings them back. The same on all devices, for each vault. They follow renamed files and leave out those that are gone.
  - *Sizes:* `left half`, `right two thirds` or `bottom 40%` put the active tile there; `60%` and `height 30%` give it that size.
  - *Days and units:* `days until 31 Mar`, `monday in 3 weeks`, `2 weeks after 5 jan`, `10 ft in m`, `100 F in C`, `2 GB in MB`. Enter copies the answer.
  - *A preview* of the selected note or task is beside the list on wide screens.
  - *Fewer windows:* a note from a template, inserting a template, the templates of daily and monthly notes, moving, renaming, deleting and sharing the open note ask in the prompt itself. Their buttons and shortcuts still open a window.
- **Hidden folders:** a folder with a dot in front of its name is not in the list of files, the quick switcher or the suggestions for links. *Settings → Hidden folders* hides the
  folders for tasks, habits and templates that way (`.tasks`, `.habits`, `.templates`), and so does the menu of the folder; their pages, search, calendar and reminders go on as before. The eye
  above the files or Alt + Shift + V shows all hidden folders, on this device; Quanta's own `.obsidian` stays out. Obsidian, public pages and AI apps (MCP) do not see hidden folders.
  When the folder for tasks, habits or templates is renamed or moved in the list of files, its settings follow.
- **Icons for folders:** "Icon…" in the menu of a folder opens 140 icons below it, which can be searched. An icon goes along when the folder is renamed or moved, and is the same on
  all devices (`.obsidian/quanta-icons.json`). A list of tasks and its folder have the same icon.
- Dark and light themes and an accent colour.
- File explorer: drag and drop, context menus, rename and move folders with everything inside them.
- **Menus and select boxes** have one design in both themes. On a phone they open as a sheet at the bottom. With the keyboard: ↑ ↓, Home, End, Enter,
  Escape, or the first letters of a line.
- **Several files at once:** Ctrl+click picks single notes and folders in the file list, Shift+click everything between two. Then *Move to…* or *Delete* above the list, in the
  right-click menu, or with the Delete key; or drag them into a folder. Escape ends it. On a touch screen, hold a note and choose *Select*, then tap the others.
  (A middle click or the menu opens a note in a new tab.)
- **Long-press menu** for fingers and pens on files and folders (right-click with a mouse): open in a new tab, share,
  version history, download, rename, copy, move to another folder, delete.
- Quick switcher (Alt+O) and command palette (Alt+P). Shortcuts use Alt, so that Ctrl keys such as Ctrl+P and Ctrl+L stay with the browser.
- **Own keyboard shortcuts:** Settings → Keyboard shortcuts (Alt+Shift+,) lists every command, also those of plugins, with its keys. Add, remove or reset
  keys, search by name or by pressing keys. Keys that another command has are only taken after asking; keys for typing, copying and those that browsers
  keep are refused. Works in every keyboard language. The same on all your devices. Whiteboards and text editing also have fixed keys of their own.
- **Cheat sheet:** hold Alt for half a second to see all shortcuts with their current keys, until you let go. Pale ones do nothing at that moment. Can be
  turned off in Settings → Keyboard shortcuts.
- Commands for writing: bold (Ctrl+B), italic (Ctrl+I), strikethrough (Alt+Shift+X), highlight (Alt+Y), code (Alt+C), link (Alt+U),
  task (Alt+X), bullet list (Alt+.), numbered list (Alt+Shift+.), quote (Alt+'), headings
  (Ctrl+Alt+1 to 6). Also for tabs (Alt+N, Alt+T, Alt+W, Alt+[ and ], Alt+Shift+[ and ]), files, text size, vaults and the pages of the settings.

## Name and look

- The app is called **Quanta**, with its own logo: on the sign-in, loading and empty screens, next to the vault's name, at
  the end of public notes, in the browser tab and as the icon of the Android app.
- Dark and light theme in the colours of the logo. The accent colour can still be chosen in the settings.
- **Your own icons:** *Settings → Icons* shows every icon of the app, with a search. Choose one to change it everywhere: to any of a large set, or to an own
  picture (SVG, PNG, JPEG or WebP). A picture of one colour follows the theme. The tools at the sides and the settings pages have their own entries, so the
  same picture can be changed in one place only. "Usual icon" and "Reset all" give the old ones back. They are the same on all your devices. The logo stays, icons of
  plugins are theirs, and those of folders and lists are chosen where they are. The switch "Own icons" shows the usual ones to everyone; the chosen ones are kept.
- "Add to home screen" in a browser gives the app its icon and opens it without the address bar.
- Colours and rules are in [docs/brand.md](docs/brand.md).

## Editor and reading view

- CodeMirror 6 with **live preview**: markdown syntax is hidden except near the cursor. A source mode is also available.
- **Code blocks**: Enter after ``` adds the end of the block. Enter three times, Ctrl+Enter, arrow down or a tap below the
  block leaves it.
- **Recognise code**: pasted code becomes a code block in its language, such as Python, C#, SQL, JavaScript, Java or Shell
  (23 languages). Undoing once gives the plain text; Ctrl+Shift+V pastes without it. The language of a block that was typed
  is filled in on leaving it. The commands "Code: Format as code" and "Code: Turn a code block into normal text" do it by
  hand. It is worked out on the device, without AI.
- Code has the colours of its language in reading view too, on shared pages, in old versions and in chat answers.
- `[[` link autocomplete. Paste or drop images to upload them.
- **Links follow:** when a note, file or folder is renamed or moved in Quanta, the links to it in all notes change with it. A link that still leads there stays as it is.
- An editable inline title that renames the file. Shift+Tab goes from the text to the title, with the name selected, and Tab goes back to the same place in the text.
  In an indented line, Shift+Tab takes the indent back first.
- The reading view renders:
  - wikilinks and `![[embeds]]` (images and notes)
  - `#tags`, `==highlights==`, `> [!callouts]` as coloured boxes, and tasks
- Links resolve the way Obsidian does (shortest unambiguous path). Clicking an unresolved link creates the note.

## Navigation and search

- Backlinks (linked and unlinked mentions), outgoing links, outline and a tag pane.
- Full-text search across file names and content, done on the server.

## Calendar

- A button in the icon bar (or Alt+Shift+C) opens a **small calendar** beside the notes. It stays open while you go from note to note; on a phone it
  is a sheet at the bottom. The button can be moved or hidden like the others.
- Dots show what a day has: its daily note or a note with that date in its properties, open tasks, late tasks in red, and what is done in grey.
  Dates that only say when a note was written (`created`, `published`, `updated`) are left out.
- A task counts for a day when its line has a date: `@Date:30/12/2026`, `📅 2026-12-30`, `due:: 2026-12-30`, or just `2026-12-30` in the text.
- Below the month is the chosen day: open or create its **daily note**, open a note, or go to the line of a task. The daily note has the folder and
  date format from Obsidian's settings for daily notes.
- **Monthly note:** press the name of the month, or the line below its days, to open or create one note for the whole month, such as `2026-12`. The small
  button beside the line has the template and the folder of monthly notes; that of the daily note has the same. (Kept in `.obsidian/monthly-notes.json`.)
- While its button is moved to another place or to the other side, the open calendar goes along.
- *Settings → Calendars → Enable calendar* hides the small calendar, its button and its shortcut, for one user on all their devices. Daily and monthly notes still open from the command prompt; the admin's
  switch turns these off as well.
- **Google, Outlook and other calendars:** their events are on the days of the small calendar, each calendar in its
  own colour, shown only — Quanta makes and changes tasks, not events. Connect an account in *Settings → Calendars*, or add any calendar with its address in iCal format; the settings say where Google and Outlook show it. Events that
  repeat, last several days or come from another time zone are on the right days. A press on one with a page or a video call opens that.
  - The tasks' calendar shows tasks only, no events.
  - The admin first registers the server with Google or Microsoft, under *Settings → Google and Outlook*: see [integrations](docs/integrations.md#google-and-outlook-calendars). The server keeps the permission
    of each account encrypted. *Remove* deletes it, and nothing at Google or Outlook. An account is connected in a browser; it works in the Android app then, too.
  - Calendars added by their address are only shown: they are changed where they are from. Changes come within 10 minutes of the other calendar giving them out, which
    Google and Outlook can take longer to do.
  - Whoever has such an address can read the calendar, so the server keeps it encrypted, shows it to nobody and does not log it. The events
    themselves are not stored.
  - **Google task sync** (*Settings → Calendars → Sync tasks*, feature `taskSync`): keeps the vault's dated tasks (without a time) and a connected Google account in step, both ways.
    Who made a task owns it. A task made in Quanta becomes a Google task in the vault's own list ("Quanta — &lt;vault&gt;"), and is changed or deleted only from Quanta; a change or
    delete at Google is put back. A task made in Google — in that list or in the account's main (default) list, where people usually add tasks — becomes a note and is shown only:
    a change or delete in Quanta is undone on the next sync, and it is changed or deleted only at Google. Done and the due day follow from the owner's side. A task in the shared
    default list is taken into one vault only, so vaults do not mix. Notes that Google sync removes are kept as deleted files, to bring back.
    A task that came from the account carries a small **"Google"** (or **"Outlook"**) label in every task view (list, board, matrix, calendar and the task pane), so it is clear it is shown only and changed where it was made. The label follows the account's provider, so Outlook task sync would show "Outlook" once it exists.
    It needs the Google account connected with *Tasks* allowed; until then the button asks to sign in again. (Not yet: tasks with a time as calendar events, renaming a task, and stopping the edit, tick or delete of a labelled task in the UI.)
- Keyboard: arrows for days and weeks, Page Up and Page Down for months, Home and End for the week, Enter for the daily note, Escape to close.
- Notes in locked folders are left out, as in the tag pane.

## Tasks

- A page with **all tasks in the folder for tasks** (list icon in the icon bar, or Alt+Shift+T) in four views, which each device remembers, and which can fill the screen:
  - **List**: Late, Today, Upcoming, No day and Done. Parts of a task are below it.
  - **Board**: columns for the status (To do, Doing, Done), the priority or the lists. Moving a card changes the task: its status, its priority, or the note it is in.
    - **Own statuses**: *Add a status* at the end of the board by status makes another one, such as "Waiting", with a name and a colour. A column is dragged by its
      name to where it belongs, or moved with *Move left* and *Move right* in its menu (⋯), where it also gets another name or is deleted; its tasks then go to *To do*.
      The order and the colours are in `.obsidian/quanta-lists.json`, so all devices have them. A task says it as `%Status:Waiting` or `%Status:"In review"`, also by hand:
      one that is not on the board yet gets a column. The line in the file of the list shows it as begun (`[/]`), because a box only knows three.
  - **Matrix**: the four fields of the Eisenhower matrix. Important is a high or medium priority; urgent is what is late, or for today or tomorrow. Moving a task to
    *Do first* or *Do quickly* gives it today, to *Plan* or *Later* a day a week from now, and its priority follows. What fits the field already is not changed.
  - **Calendar**: a month with the tasks on their days, and those without a day beside it. Moving a task changes its day; a press on a day adds one. On a phone,
    dots show the days with tasks, and the tasks of the chosen day are below.
    *Week* and *Day* have the hours: a task is at its time, and one without a time is above them. Dragged to an hour, a task gets that time (every half
    hour is a place); dragged to the top, it loses it. A press on an empty hour adds a task there. Things at the same time
    are beside each other, a line shows what time it is, and the name of a day in the week opens it. On a phone the week goes sideways. Each tile remembers what it shows.
- Cards move with a mouse, a finger or a pen; the menu of a task does the same without moving. Ticking, changing or deleting a task changes the note it is in.
- **Quick entry** on that page, from anywhere with Alt+A, or right in a column, a field of the matrix or a day: `Call Omar tomorrow 5pm !high #work ~Clients` gets a date, a time, a priority,
  a tag and a list. It can be said, too: "Call Omar today on 6pm and remind me 20 min before, high priority, in home list". **Symbols bring suggestions**: `@` a day or time, `^` a reminder, `!` a priority, `~` a list, `#` a tag. `*` how often. Enter or Tab takes one. What was understood is coloured in the text and stays there.
  - Below the field is the whole task as **one expression** that can be copied, and what it means **in plain words**: "“Call Omar” tomorrow at 7:00 PM, then every month. Reminds you
    10 minutes before: tomorrow at 6:50 PM." It says when a reminder has already passed, and which symbols it did not understand.
  - The **buttons** Day, Time, Reminder, Repeat, Priority, List and Tag open their choices right there and write the symbol. Each shows what is chosen; *Clear* takes it out.
  - The **note of a task or habit** says the same under its title, while it is edited and while it is read. It follows the symbols at once and is not written into the
    file, so that it can never say something else than they do.
- The **backlinks** of a note also list the whiteboards that link to it, and links in tables. What was typed can still be undone after a note gets another name.
- **Human conversion**: a box of its own beside a task or habit, and under the title of its note, says in plain words what it is: "“Playing” today at 9:00 PM.
  Reminds you 15 minutes before: today at 8:45 PM. Low priority." It is worked out from the task each time, so it is always right, and the description
  is only for the user's own words.
- **Done** lists what was done by day, also each day of the last month on which a task that repeats was done.
- Two tiles with tasks, or with habits, can each be looked at in their own way, and stay like that.
- **Choosing a time or a day** looks the same everywhere: an hour and the minutes with one press each, or written ("6:15 am"), and a month for the day. Times are shown in the way of your device.
- The plus of a column opens the **field in that column**, without a window. Enter adds the task and the field is ready for the next one; Escape, or leaving it
  empty, closes it. A text that is not added yet stays. A press on a day of the calendar does the same on that day.
- It understands English words, with or without `@`: today, tomorrow, friday, next friday, in 3 days, next week, 5 jan, 2027-01-05, 1/2/2027 (the day first), 17:00, 9am.
  A list with spaces is written `~"New house"`. Several lines that are pasted become several tasks.
- **Tasks that repeat:** `*monday`, `*daily`, `*2w`, or in words, "every day at 9am", "every 2 weeks", "every month on the 5th", "every weekday"; `every 3 days when done` counts from the day it was done.
  Or any **length of time**: `*30m`, `*1h30m`, up to `*1y1mo1d1h1m1s` (`m` is a minute, `mo` a month), or in words, "every 30 minutes". In the note it is `*Repeat:30m`; `@Repeat:30m` from before is still understood. It is shown in words: *Every day* for `*Repeat:1d`, *10 minutes before* for `^10m`. In a note a press on it shows the expression again. Such a task comes back on
  the same day at its next time; what was missed in between is left out. Its reminder comes each time, at most once a minute.
  Without a day it starts on the first such day. The field *Repeat* of a task does the same. A repeating task that is ticked comes back on its next day, with its subtasks
  open and its reminder on the new day; days that were missed are left out. It works wherever it is ticked: on the page, in a list, in the editor or in the reading view.
  - The note of a task stays the same note, and its properties keep the days on which it was done (`done: [2026-12-28, 2026-12-29]`).
  - A line gets the next one above it, and stays below as done, as Obsidian's Tasks plugin does it. Rules of the plugin that Quanta does not know are kept as text.
- **Lists are files, and tasks are notes.** The folder for tasks (*Settings → Tasks*, `Tasks` at first) has a file for each list, such as `Home.md`, with a line for each task: a box and its
  title, which is a link. The folder `Home` beside it has a note for each of these tasks, with all its details. Ticking the line ticks the task, and the other way round,
  also when it is done on another device or in another editor. Other text in the file of a list stays, and a line that is deleted there comes back: the task is still there.
- Boxes in the note of a task are its subtasks. Every new task is a note of its own; boxes that you write into the file of a list are tasks, too. Boxes in other notes are not on this page; they still remind you when they have a time, and `~Home` in one moves it to that list. *Make it a note* in the menu of
  such a line gives it one, with what is below it; a note that is no list keeps a link in its place.
- **All about a task is text in its note**, in the first line: `!Priority:High, %Status:Todo, @Date:30/12/2027, @Time:12:00pm, ^Reminder:1h30m, ~List:Home #work`.
  Quanta shows each of these as a small label with its own colour, in the editor and in the reading view. A press on a label offers its other values, and the + after them adds what is not said yet.
  With the cursor in a label, its text can be written. *Done* finishes the task, and another list moves the note there.
- The line can also be written in words or short symbols, `high priority, remind me at 3 pm 1/1/2027` or `!high @tomorrow 3pm`; it gets the form above when it is left, or when the note is opened.
  A note in the folder is a task when every word of its first line is understood; any other note there is a list. Another text for the task is another name for the note.
- **The same symbols in every note:** `- [ ] Call mom @today 6pm ^20m !high ~Home #family`. They bring the same suggestions and are coloured while writing. When the line is left, they get their
  names: `!Priority:High, @Date:29/12/2026, @Time:6:00pm, ^Reminder:20m`. Written like this, they are the same coloured labels in every note, also outside tasks, but not in code. `%doing` sets the box. `~Home` puts the task into that list: it gets a note there, and the line stays as a box with a link, which is ticked together with it.
  Words without a symbol stay as they are, as do lines that are no task.
- **Without symbols:** *Settings → Tasks* and *Settings → Habits* have a switch *Symbols while typing*, for one user on all their devices. When it is off, `@`, `^`, `*`, `!`, `%`, `~` and words such as "tomorrow"
  are plain text in the field for a new one: no suggestions and no expression. Everything is chosen with the buttons, which then show icons, and tags still work. The command prompt and notes understand the symbols as before.
- **Settings → Symbols** shows all that can be written, for tasks and in Markdown, with what it looks like. It is only there to look things up.
- **One look everywhere:** the menu of the settings, an empty tab, the quick switcher and the page with templates look like the tasks and habits: lines with an icon, the chosen one in the accent colour,
  and the shortcuts beside them. On a phone, hints about keys are left out. The settings are in groups: *General*, *Features* (tasks, habits, calendars and so on), *Vaults and account*, and the server for admins.
- **Places at the side:** All tasks, Today (with what is late), Next 7 days (day by day), each list, each tag, and what is done, with the number of open tasks. On a narrow
  page they are in a field above the list. Each list has a colour, which can be chosen. A new task gets the day, the list or the tag of the place it is written at. The page can also be filtered by words.
- **A task opens beside the list** when there is room, and in a window otherwise. Beside the list there is no button to save: changes are written by themselves. Subtasks can be
  added and ticked there; they are boxes in the note.
- A list whose name starts with an emoji has it as its icon: `🏠 Home`. The + above the lists adds one right there: its name, its colour
  and its icon are chosen in its own line, without a window. The pencil of a list, or a double click, changes them later, and its notes move along.
- A task that was begun is `- [/] text`, as in many themes and plugins of Obsidian. It has a half full box on the page, in the editor and in the reading view.
- Tasks stay plain text. A line with the signs of Obsidian's Tasks plugin, `- [ ] Call Omar #work ⏰ 17:00 ⏫ 📅 2026-12-29`, is understood, too, and keeps them when it is changed;
  Obsidian's plugin does not know the labels of Quanta. A task ticked on the page gets the day it was done (`@Done:29/12/2026`, or `✅`).
- When another device changed the note, the task is looked for again, and nothing else is overwritten.
- Notes in locked folders are left out.

## Habits
- **Habits** has its own icon and page (`Alt+Shift+H`), apart from the tasks but with the same look: the same field for a new one, and *List*, *Board* (by the time of the day), *Matrix* (the last seven days) and *Calendar* (how much was done on each day), for what is done every day or on some days of the week.
- In the matrix, each habit is a line with the **last seven days**: one tap on a day says that it was done, another one takes that back. Today has a stronger border, days that a habit is not for a dashed one. At the end is its streak: how often it was
  done in a row. Days that it is not for do not break it, and neither does today while it can still be done.
- At the side are the **times of the day** (morning until noon, afternoon until 17:00, evening, or any time), worked out from the time of each habit, and **areas**, which are its tags: `#health`. Below them is how much of today is done. On narrow screens, a choice at the top has the same places.
- A new one is **written like a task**, `Read every day 9pm #learning`, with the same symbols and suggestions; without a rule, it is for every day. The buttons below the field choose its days, its time, its reminder, its routine and its area. Added at a time of the day, in a routine or in an area, it gets what that place stands for.
- A habit can be there **more than once a day**: "Drink water every 45 minutes", or a choice in *Repeat*, which is the same one that tasks have. Each tap counts once more and
  sets the next time; the minus takes one back. The note keeps the count (`done: [2026-12-29x3]`), and the streak still counts days.
- A click on a habit shows how it went: its streak, the best one, how often it was done in all, the time of the focus timer, and a square for each day of the past months. With enough room it opens at the side, where all its fields and its notes can be changed.
- *Consistency* shows the last 30 days of the habits on the page: the more of a day was done, the stronger its colour. A habit counts there from the first day it was done.
- **Routines** are groups of habits that you make yourself, such as "Gym days", with a name, a colour and an icon: the + beside *Routines* at the side makes one. On the page of a routine, a habit written above is
  added to it, and those you have already are offered below, one press each. `~Gym` in a habit, the button *Routine* or *Routine* in its details puts it there, too. A habit is in one routine or in none.
- **Habits have their own folder**, `Habits` at first; *Settings → Habits* changes it. Each routine has a file there (`Habits/Gym days.md`) and a folder with its habits; those in no routine are in `Habits/Inbox`.
  Lists of tasks are not shown there, and can have the same names. Habits from before, in `Tasks/Habits`, move to `Habits/Inbox` by themselves when the vault is opened; other notes there stay.
- A habit has **no status**: it is done on days. One from before loses the `%Status:Todo` in its note with its next change.
- A habit is a task that repeats, with its own note in one of these folders (`Habits/Inbox/Read.md`); the days are in the properties of the note (`done: [2026-12-28, 2026-12-29]`). So it can also be ticked
  in the note or on another device. Habits are not on the page with the tasks. A task that repeats becomes a habit when *Habits* is chosen as its list.
- A habit that was missed is there again on its next day. Its reminders come on the next days, too, for two weeks after Quanta was last open.
- Habits and tasks have a switch each, and work without the other. The admin has one for everyone (*Server settings*), and each user has one for themselves on all their devices: *Enable tasks* in *Settings → Tasks* and *Enable habits* in *Settings → Habits*.
  What is off has no page, no button and no reminders; its notes stay, with their days. In other vaults its reminders end when the vault is opened again. AI apps that are connected still see them.
- **Prayer times** (*Settings → Habits*, off at first): adds Fajr, Dhuhr, Asr, Maghrib and Isha as daily habits in the routine "Prayers". The country and city are guessed
  from the clock of the device; 243 countries and territories are there, or the location of the device is taken, rounded to about a kilometre.
  - The times are worked out in the browser for each day, without a service, so they follow the seasons and summer time. Reminders of the next 14 days have the time of their own day.
  - The usual method of the country is chosen (Egypt, Umm al-Qura, Karachi, Turkey, Muslim World League and 12 others), and can be changed, as can the school for Asr. Minutes can be added
    or taken away for each prayer, to have those of the mosque.
  - Far north, Fajr and Isha stay within a seventh of the night from the day. Where the sun does not set or rise, the times of latitude 48 are taken. An Isha after midnight is shown as 23:59.
  - *Remind me before* gives a second notification before each prayer ("Asr in 10 minutes"), from 1 to 60 minutes ahead; 10 at first, 0 for none. A prayer with a reminder of its own has only that one.
  - Turning it on adds them at once. A habit that was there already, such as "Fajr" or "الفجر", becomes the prayer and keeps its days.
  - A prayer keeps its times when it gets another name or routine (`prayer: fajr` in its properties). Turning it off keeps the habits, with the last times.

## Focus timer

- Work on one task or habit for a chosen time, with a **break** after it. *Focus on it* in the menu of a task, *Focus* in its pane, or `Alt+Shift+P`, which also pauses and goes on. Without a task open, it asks which one.
- 15, 25, 45 or 60 minutes or any other number up to 600, a break of 5, 10 or 15 minutes or none, and a sound at the end or not. Each device remembers the last choice.
- A small panel at the bottom shows the time that is left, whatever is open. It can pause, get 5 minutes more, be stopped, finish the task, and start again after the break. It goes on after a reload, and is the same in all tabs of a browser.
- **The time is added to the task**, as text in its note or line: `@Spent:1h15m`. The page with the tasks shows it, too. Stopping early counts what was worked until then; breaks and pauses do not count.
  When the note cannot be written, or another vault is open, the time waits on the device. Signing out ends the timer, and drops what still waits.
- Of a line that repeats, the time stays with the one that is done. The note of a task that repeats, and that of a habit, add up all of it.
- With *Reminders* turned on, the notifications at the end of the work and of the break also come while Quanta is closed or the phone is locked. The timer itself runs on one device, and is not shown on the others.

## Reminders

- **Again and again:** `^every:15m` reminds every 15 minutes from the time of a task until it is done: `Drink water ^every:15m`, "remind me every 15 minutes", or a choice in *Reminder*.
  Without a day it begins now. It pauses from 22:00 until 9:00, unless the task begins later than that (for habits, from when you sleep). A habit is reminded of like this on each of its days, from its time (or 9:00) on, until it is ticked for that day.
  That is not the same as `*15m`, where each tick counts once and the habit is there again 15 minutes later. The next 100 of a task are planned; opening Quanta plans more.
- A **notification at the time of a task**, on every device where it is turned on (*Settings → Reminders*, or the hint on the tasks page), also while Quanta is closed. Pressing it opens the note.
- **What reminds you** is chosen in *Settings → Reminders*, for a vault and on all devices: *Tasks* and *Habits* have their own switch, which changes nothing for other people on the server.
- **Quiet while you sleep:** habits do not remind you from 22:00 to 7:00, or at other times that you choose. What would have come in the night comes once in the morning. A habit with its own time, such as a prayer at 5:00, still comes then.
- **Earlier than that:** `^10m` in a new task, "remind me 10 minutes before" in the first line of its note, or *Reminder* in the window of the task. Any mix of years, months, weeks,
  days, hours and minutes works: `^1h10m`, `^1d2h30m`, `^1y3mo2d` (`mo` is a month, `m` a minute). Months and years are counted on the calendar.
  A task with only a day reminds you when you ask for it (`^0m`, `^1d`), at 9 in the morning.
- **Browsers** get them through the service of their maker (Google, Mozilla, Apple), which cannot read them. They need an address with https://, and on an iPhone or iPad,
  Quanta on the home screen. **The Android app** fetches the list and sets the alarms itself: it needs no Google services, and reminds without a connection, too.
- With fingerprint sign-in on, the app shows only "Reminder" on the lock screen. Signing out ends the reminders of a device.
- The times are worked out by the app when it is open: a task that was changed only on the server (GitHub sync, a connected AI app) counts once Quanta was opened somewhere.
  The Android app looks for changes about every 15 minutes. Tasks in locked folders do not remind you, and a reminder that was missed for 12 hours is left out.

## Settings

- One window with a menu, a **search over all settings** (Enter opens the first one and marks it on its page), and cards. On a phone, the menu and the page are two screens.
- **A switch for every feature** at the top of its page: tasks, habits, calendar, reminders, AI, shared notes, GitHub sync and community plugins. It is only for that user, on all
  their devices. When off, its button, commands and the rest of the page are hidden, and the menu says *Off*. The page stays, to turn it on again. Nothing is deleted.
- What the server does by itself stops, too: no reminders are sent (those of tasks, habits, prayers and the focus timer each with their own feature, in all vaults), and vaults do not sync with GitHub until it is on again. Public links keep working until they are stopped.
- **Reset** puts the settings of *Editor* and *Appearance* back to the usual ones.

## Missed tasks and habits

- A **bell with a number** at the side, and on phones above the notes when there is something (`Alt+Shift+B`, or *Show what was missed* in the command prompt).
- It lists **tasks** whose day or time has passed, **habits** that were not done on one of their last 7 days, and **reminders** that came before a task that is still to come.
  A habit counts for today only when its time has passed. Prayers count with their own times.
- Right there: tick a task or move it to today or tomorrow, say on which day a habit was done after all, open the note, or **put it away**, one or all.
- What was put away stays away on all devices (`missed` in `.obsidian/quanta-lists.json`), until the task gets another day.
- Everyone can turn it off in *Settings → Reminders*, and the admin for all.

## Tables while writing

- Markdown tables are **real tables in the editor**. Write in the cells; the note keeps the Markdown, and only the cell that was changed is changed there.
- **New table:** Alt+G, *Insert table* in the menu of a note, or paste cells copied from a spreadsheet.
- **Keys:** Tab and Shift+Tab go through the cells, and Tab in the last one adds a row. Enter goes down; in an empty last row it ends the table. Shift+Enter is a new line
  in the cell. The arrow keys go through the cells, into the table and out of it. Escape leaves it. Undo works for cells, too.
- The buttons beside and below a table add a column and a row. Its menu (the dots, or a right click on a cell) adds, moves and deletes rows and columns, sorts, and aligns.
- **Letters and numbers:** while writing, the columns have letters above them and the rows numbers beside them (the head is row 1), so that `B2` is easy to find. Those of the open cell stand out.
- **Rearranging:** drag a letter to move its column, or a number to move its row; with a finger or pen, hold it first. A right press (or a tap) on one has the menu of that column or row: copy, cut, paste, add, move, sort, align, delete.
- **Selecting cells:** a press on a letter or number selects the whole column or row, with Shift several; dragging over cells or Shift and a press select a block, Ctrl+A twice the whole table. Ctrl+C, Ctrl+X, Ctrl+V and Delete work on all of them, also between two tables, and from and to Excel or Google Sheets. A table grows when more is pasted than it has room for. In the same table the formulas are copied; other tables get their results.
- **Wide tables** use the empty space on the right of the text before they scroll. Words and numbers in cells are never cut in two.
- **Formulas:** a cell that begins with `=` shows its result, in the editor, while reading, in templates and on shared pages. A press shows the formula again; the note always keeps the formula.
  - Columns of the same row by their name, `=Limit-Remaining` (`[Total cost (EUR)]` when it has other signs than letters), by their letter, `=B-C`, one cell with `=B2-C2`, and numbers with `+ - * / ^ %`.
  - `sum`, `avg`, `min`, `max` and `count` of a whole column (`=sum(Limit)`) or of cells (`=sum(B2:B5)`). A total does not count itself or other totals of its column. Also `round`, `floor`, `ceil`, `abs`,
    `sqrt`, `if(Used > 100, "High", "OK")`, `and`, `or` and `not`.
  - A formula that points to an empty cell shows 0, as in Excel.
  - `26,000`, `24.081,70`, `$5`, `15%` and Arabic digits are understood, and results are written the same way as the numbers they come from.
  - Typing `=` shows the columns and functions. Where a value is missing, a press on another cell puts it in. *Use this formula in the whole column* in the menu of a cell fills the empty cells of its column.
  - Sorting goes by the results, and rows with totals, or called "Total", stay below. Cells go along when rows and columns are added, moved, sorted or deleted, and names when the head of a column is changed. A mistake says what is wrong in the cell.
  - A new row gets the formulas of its columns, when the rows next to it have them. Below a total it stays empty.
  - **From one table into another** of the same note: `=Cards!C5` or `=sum(Cards!Limit)`. Press a cell of the other table while writing, or choose the table from the list. A table gets its name by a press on the one above it, or in the menu of a cell (*Name this table*); without one it is `Table1`, `Table2` and so on. Formulas go along when a table gets another name, or when tables are added above. The name is a comment above the table (`<!-- table: Cards -->`), which other apps do not show.
  - **From a table in another note:** `=[Note1].[Cards]!C5` or `=sum([Note1].Cards!Limit)`. The first letters of a note offer those with
    tables, then the list shows the tables of the note, and its totals and columns. The note is found as for a link (`[Folder/Note1]`
    when two have the same name). Results follow when the other note changes, and the name in the formula when it is renamed or moved.
    When rows or columns of the table are added, moved, sorted or deleted, the formulas in the other notes go along, and undoing that brings them back. What is changed in the
    text of a table, or by another app, they do not follow: a whole column is safer there.
    Cells of a locked note are only for notes in the same locked folder, and a public page shows no results from other notes.
  - Other apps, such as Obsidian, show the formula itself.
- Bold, links, tags and pictures in cells look as in the rest of the note, and show their Markdown while the cell is written in.
- *Edit as text* shows the Markdown of the table. So does a search that finds something in it. Tables in lists and quotes stay text in the editor.

## Templates

- **The Templates page** (button in the left bar, or Alt+Shift+M) shows every template as a small picture of the note it makes. Each has a colour and an icon. Add one of eight examples with one tap
  (daily note, meeting, week, month, project, book, study notes, trip, recipe); their pictures are filled in, to show what they are for, or *New template* for your own. From the menu of a card: use for daily or monthly notes, rename, copy, delete.
- **Editing:** a template is a normal note in the folder `Templates`, with a toolbar above it. *Name*, *Date* and *Time* put in what is filled in later, and the list of dates
  shows how each will look. *Preview* shows the finished note, *For daily notes* turns it into the start of every new daily note, *Use* makes a note from it.
- *Save as template…* in the menu of any note makes a template from it.
- **In the calendar:** choose a day, then *New note from template*. The note gets that day and shows on it. Quanta remembers the folder that was used for each template,
  per device. From anywhere: Alt+Shift+N, for today.
- **Daily notes** can have a template: with the small button next to *Create daily note*. Voice notes that go to today's note use it, too. Notes with text in them do not change; one that is still empty gets the template when it is opened from the calendar.
- **While writing:** type `#` and the name of a template, as in `#Meeting` or `#{Meeting}`, and press Enter to insert it. Escape, or a space, leaves a normal tag.
- Alt+Shift+I inserts a template into the open note. Its properties are only taken along when the note is empty.
- `{{title}}`, `{{date}}` and `{{time}}` are filled in, `{{date:dddd D MMMM}}` has another format, and `{{date+1}}` or `{{date-7}}` is another day.
- The folder, the formats and the template for daily notes are in the settings files of Obsidian's own plugins (`templates.json`, `daily-notes.json`), so templates from there work.
- Templates are left out of the calendar, the tasks page and the views of tags.

## Encrypted locked folders

- Right-click or long-press a folder and choose **Lock with passphrase**. Its notes, whiteboards and attachments are
  encrypted **in the browser** (XChaCha20-Poly1305, key from the passphrase with scrypt). The server, its database, a
  linked GitHub repository and linked servers only get the encrypted files, and never the passphrase.
- **Nobody can recover the files when the passphrase is forgotten**, and the file `.locked.json` in the folder is needed
  to open it (it holds the folder's key, encrypted with the passphrase). Include it in backups.
- Unlocked for the current page only: closing or reloading it locks the folder, and so does not using the app for
  15 minutes (Settings → Editor), or **Lock now**.
- Always left out of search, AI chat and actions, connected AI apps, plugins and public links, also while it is open.
- Locking deletes the older readable versions and public links of its notes, on linked servers too. The server then
  refuses readable text in the folder, for example from a page that is still open on another device.
- Moving files in or out encrypts or decrypts them. The passphrase can be changed, and the lock removed.
- Not hidden: names, sizes and dates of the files. Backups from before, and the history of a linked GitHub repository,
  still have the old text. As with any web app, the server's admin could change the app itself to catch a passphrase.
- Web pages cannot be clipped straight into a locked folder, because the server downloads them; move them in afterwards.

## Data safety

- **Undo after deleting**: files, folders with all that is in them, and tasks, wherever they were deleted in Quanta. The message has the button for ten seconds; later, type `undo` in the command prompt.
  A folder with a locked folder in it, and more than 50 MB at once, cannot come back: Quanta says so before.
- Undoing a deletion also brings back the older versions of the notes and their public links. The server keeps them for a day; another note with the same
  name never gets them, and locking a folder removes them.
- **Version history with a slider**: drag a slider at the top of a note to see it as it was, or what has changed since.
  - A version is kept at most every 2 minutes while a note changes. Older ones are thinned out: one per 15 minutes
    after an hour, one per hour after a day, one per day after a week (400 at most).
  - Any version can be restored. The text it replaces is always kept as a version too.
- **Optimistic concurrency**: every write carries the version it was based on. A stale write gets 409 instead of
  overwriting another device's change.
- Attachments up to 50 MB. Plugins and their settings live under `.obsidian/` in the vault, as in Obsidian.

## Public sharing

- **Share to web** (note menu or command palette) turns one note into a read-only web page that needs no login, as an
  open link or with a password. Visitors always see the latest text.
- Only that note and the images embedded in it can be opened. Links to other notes and embedded notes appear as plain
  text, and properties (frontmatter) and HTML comments are left out.
- **Whole folders:** hold or right-click a folder → *Share to web*. Visitors get a small website: the list of files with subfolders, and the open file
  next to it (one after the other on a phone). Links between its notes work, whiteboards are drawn, pictures and recordings are shown, and other files
  can be downloaded. What you add later is public, too; what you move out is not. Hidden files, locked folders and handwriting on PDFs stay private.
  The dialog says how many notes and files become public. Locking a folder ends its link for good.
- The link follows the note or folder when it is renamed. It ends when you stop sharing or delete it.
- A globe in the note's header shows that it is public, by itself or with its folder; shared folders have one in the file list, and Settings → Shared notes lists every link in the vault.
- Password guessing is limited to 10 attempts a minute per link. Changing the password locks out earlier visitors.
- The admin can turn public sharing off for the whole server, which stops all links at once.

## AI

- **AI…** in a note's menu (or the command palette) works on the whole note or on the selected text: summarize, find
  action items, suggest tags, fix spelling, make clearer or shorter, or rewrite with your own instruction.
- **Every change is reviewed first**: the answer is shown as added and removed lines, and nothing is saved until you
  accept it. The text it replaces is kept in the version history. Unfinished answers can never be accepted.
- Providers: **Anthropic, OpenAI, Gemini**, or any server with an OpenAI-compatible API, which includes local models
  with **Ollama** and **LM Studio**.
- The admin chooses who provides the key: **one key for all users**, **every user adds their own**, or AI off.
- Keys are stored encrypted, never returned by the API, and only sent to the provider they were entered for.
- Users can only connect their own server addresses when the admin allows it, because the requests come from the
  Quanta server. Each user can make 20 requests a minute.

## Web clipper

Press the globe icon (or run *Clip web page*), paste an address and choose how to save the page:

- **Article**: only the text and images, without menus and ads, as a note you can edit and search. The images are saved in
  the vault too (optional). The note gets properties for its source, author, site, dates and description, and the tag
  `clippings`, much like Obsidian's own clipper.
- **Full page, saved copy**: the page with its styles, fonts and images in one HTML file in the vault. It works offline
  and stays the same if the page changes or disappears.
- **Full page, live view**: opens the real site inside the app. Sites that do not allow this are shown as a fresh copy
  without scripts. A saved copy is kept, and shown when the site is down.

While looking at a full page you can switch between the saved copy and the live view, save a new copy, or open the original.

- Saved copies have no scripts: parts that a page only builds with scripts are missing, and videos do not play.
- The text of full pages is not found by search or the AI chat. Save an article for that.
- The server downloads the pages, from the public internet only: addresses on private networks are refused. Pages that
  need a sign-in cannot be saved.
- Your choices are remembered (per device). The admin can turn the clipper off.

## Research and cite

- **Two tabs at once:** the button at the right end of the tab row, *Show beside* in a tab's menu, or *Open beside* in a
  file's menu. Next to each other, or above each other where it is narrow (phones). The divider can be moved.
- **PDFs open in the app** ([PDF.js](https://mozilla.github.io/pdf.js/), served by this app): page number, zoom, and text
  that can be selected. Also from locked folders, decrypted in the browser.
- Select text in a PDF or in the saved copy of a web page and press **Quote in …**: the passage goes into the note beside
  it as a blockquote, after the paragraph with the cursor. With no note there, *Notes on (name)* opens for it.
- Below the quote is a **link back to the exact passage**, with the page number of a PDF or the address of a web page. A
  click opens the source beside the note and goes there.
- Quoted passages are **highlighted in the source**; a click on one goes to its quote. The links in the notes are all that is
  stored, so deleting a quote removes its highlight, and links like `[[Paper.pdf#page=3]]` work as in Obsidian.
- **Write on PDFs** with a pen: see [Whiteboard and handwriting](#whiteboard-and-handwriting).
- Arabic and Hebrew are put back in reading order when a PDF stores them the way they are drawn.
- Quoting from a locked folder into a note outside it asks first.
- Not possible: quoting from the live view of a page (switch to the saved copy), or from scanned PDFs without text.
  The links follow when a source gets another name.

## Whiteboard and handwriting

Press the pen icon (or run *Create new whiteboard*) for an endless page to write and draw on, made for tablets with a
stylus.

- All tools, widths and colors are in one row at the top, so the page gets the rest of the screen. On a narrow screen the
  widths and colors open with a tap on the color button (or a second tap on the pen) and close when you write. On a
  phone or a narrow tablet, paper, fingers and picture are in the *More tools* menu.
- **Pen**: every position the pen reports is used, with its pressure. Three widths, any color, and a highlighter.
- **Fingers never write.** They move and zoom the page, or do nothing at all; choose with the hand button. A tap with two
  fingers undoes. Fingers can be allowed to write, for phones and tablets without a pen.
- **The writing hand is ignored**: while the pen is down, shortly after, and whenever a touch is as large as a palm. If the
  hand moved the page just before the pen landed, the page goes back.
- Eraser (whole lines), select by drawing around, move, resize, delete, undo and redo.
- Paper: blank, lines, grid or dots. Full screen.
- **Write on PDF pages:** the pen button above a PDF opens the same pen, highlighter, eraser, selection and finger settings.
  The check mark goes back to reading and selecting text. The PDF itself is never changed: the ink is kept next to it in
  `Paper.pdf.ink`, which the file list doesn't show. It moves, is copied and is deleted with the PDF, is encrypted in locked
  folders, and what two devices write at the same time is brought together. Other PDF apps don't show the ink; for them, save it as a PDF:
- **Save as PDF:** a PDF with its handwriting on the pages, or a whiteboard, as a normal PDF for any app, to send or print.
  Download it or keep it in the vault, from the download or picture button, or from the menu in the file list. Handwriting
  stays sharp at every size. A whiteboard goes on A4 pages with its paper lines, divided between two lines of writing; a very
  wide one becomes a single large page. Shapes and typed text on it become pictures, so that text can't be selected. A copy
  of a PDF with a password keeps the password.
- Shapes, arrows, text and images, with the tools of [Excalidraw](https://github.com/excalidraw/excalidraw).
- Boards are `.excalidraw` files in the vault, which Excalidraw itself can open, too. They are synced like notes. Typed text
  on them is found by search, and handwriting, too, once that is turned on:
- **Search in handwriting** *(off until you turn it on in Settings → AI)*: the AI reads what you write on whiteboards and PDFs,
  in any language it knows, and search finds it. A result on a PDF opens at the page. Needs an AI connection with a model that sees pictures.
  - Only pictures of the pen's lines are sent, not the PDF or the highlighter. Locked folders are left out, and locking a
    folder deletes what was read in it.
  - Only what changed is read again, three minutes after the last change, or right away when you search.
  - The search panel says when something is not read yet, and why. Connected AI apps find handwriting as well.
- **Notes and PDFs on a board:** the button with a page and a plus (or a drag from the file list) puts them on the board as cards. The sign with a link on a card
  opens the file, as does *Open* when it is selected. Links typed as `[[Note]]` count, too. Cards follow when a file gets another name or place.
- **Ask AI about a board:** the sparkles button sends what is selected, or the whole board when nothing is: the typed text, the arrows between cards, a picture
  when there is handwriting, a drawing or a photo, and the text of the notes and PDFs that the cards lead to. *Find connections*, *Find gaps*, *Write a document*, or a question
  of your own. The answer can be saved as a note next to the board, put on the board or copied; nothing is saved before that.
  - Pictures need a model that sees pictures. A board of typed cards alone works with any model.
  - Very long notes are shortened, and PDFs without text (scans) are named as not read. A large board becomes one picture, so for small handwriting select a part.
  - Boards and notes in locked folders are never sent, nor the cards that name them.
- When two devices change the same board, the lines of both are kept. Changes from another device show when you come back
  to the board.
- "Save as picture" puts a PNG next to the board, to use in notes.

## Live updates between devices

- A note, whiteboard or folder that changes on one device changes on the others within about a second, in the editor and
  in reading view. The same goes for changes by GitHub sync, linked servers, AI apps and voice notes.
- **Typing on two devices at once:** both texts are brought together, word by word. The cursor stays where it is, and
  undo only takes back what was typed on that device. There is no "reload the page" any more.
- Tabs follow a note that was moved or renamed elsewhere. A folder locked on one device closes on the others.
- **Without a connection:** what could not be saved is saved and merged when the connection is back, as long as the page
  stays open.
- A note that was deleted elsewhere while it was being changed here is kept.
- Only the open page listens, to save battery. When you come back to it, it catches up.

## Android app

- An APK ([`android/quanta.apk`](android/quanta.apk)) whose first screen asks for the server address, email and password. It can also create an account, or start the setup of a new server.
- **Test connection** says whether a Quanta server answers at the address, and whether the connection is encrypted.
- It stays signed in and opens the notes straight away the next time. The password is stored only for fingerprint sign-in, and encrypted.
- **Fingerprint sign-in** (Android 9 and newer): turn it on in *Settings → Account* in the app. It then asks for the
  fingerprint when it opens, and after 5 minutes away, and can sign in with it after signing out.
  - The password is encrypted with a key that stays in the device's key store and works only with a recognised fingerprint. Adding a
    fingerprint to the device makes the key useless, and the password is needed once.
  - The password always works too. Turning the switch off deletes what was stored.
- Finds out by itself whether the server uses HTTPS, and asks before a password goes over an unencrypted connection.
- Pen pressure, choosing files, saving files to the device, voice notes and full screen work as in the browser.
- The back button closes what is open, then goes to the note before, then leaves the app.
- Pulling a note down from its top with a finger opens the command palette, here and in the browser of a phone or tablet.
- What was just typed is saved when the app goes out of sight.
- Links to other sites open in the browser.
- **Reminders** of tasks, without Google services (see [Reminders](#reminders)).

## Voice notes

- The microphone button in the ribbon (or the command *Voice note: Start or stop recording*) records while you go on
  using your notes. Pause, continue and stop are in a small panel, and the screen stays on.
- The text goes to today's note, the open note or a new one. Today's note is found by its date (`2026-12-25`), or made
  with the folder and format in `.obsidian/daily-notes.json`.
- The recording is saved in `Recordings/` and can be played in the note. A short text goes right under it. A longer one
  gets its own transcript note with times.
- Optional speaker labels ("Speaker 1", "Speaker 2"), and 29 languages to choose from, or detected.
- With AI set up: takeaways and `- [ ]` action items. Only the text goes to the AI, never the sound.
- *Transcribe…* in the menu of a sound file (mp3, m4a, wav, ogg and others) does the same for recordings made elsewhere.
- **Local:** the speech model (Whisper) runs on your server, one recording at a time, in its own low-priority process.
- **Nothing lost:** the sound is put aside in the browser every few seconds, and offered again after a crash. The text
  is put into the note also when the app is closed.
- Sound in locked folders is never transcribed. When a folder is locked while a recording waits, the copy of it on the server is deleted within seconds.
- Admins pick the model (Fast, Balanced, Accurate or Best) or turn voice notes off. The model is downloaded with the first
  recording.
- Browsers allow the microphone only over HTTPS (or on localhost).

## AI chat

- Ask questions about your notes in a panel in the **right sidebar**. Settings → AI moves it to the left one or hides it
  (per device).
- Uses the AI connection that is already set up: a cloud provider or a local model, shared or your own.
- With each question go the open note and the parts of other notes that fit it best, found by a word search in the
  browser, plus a few recently changed notes when there is room. *Open note only* limits it to one note. Every answer lists the notes that were sent.
- Answers link to the notes they come from. Follow-up questions, stop, ask again and copy.
- **Agent**: say what to do ("Plan my trip to Rome in May"), and it proposes notes, additions, changes of a passage, renaming, tasks, habits, changing,
  ticking and deleting them, and text for today's note. Each is a card that shows exactly what will be made or changed. Nothing is done before you accept;
  single ones can be left out, and one *Undo* takes all of them back. It works with every provider, also local models.
  - What it proposes is checked in the browser: a day it cannot read or a name that fits several tasks is an error on its card, never a guess. Locked and
    hidden folders are out of reach.
  - The names of tasks, habits, lists, routines and folders are sent with a question for this, but not with *Open note only*.
  - `ask …` or `ai …` in the command prompt asks without opening the chat first.
  - The admin can turn the agent off, and the chat only answers then.
- Nothing in an answer (such as an image) is loaded by itself.
- The chat stays in the browser tab: it survives a reload, and is gone when the tab closes or you sign out.

## Connected AI apps (MCP server)

- Connect **Claude** (web, desktop, phone), **Claude Code** and **Codex** on your own computer, **Cursor** or another app that supports the Model Context
  Protocol. You use your own subscription in that app; Quanta needs no AI key for it.
- Under Settings → AI, choose the app: the page gives the command or the settings for it, with the key filled in. Each key opens **one vault** and is either read-only or may also
  suggest changes. Keys are shown once, stored as a hash, and stop working at once when removed.
- Apps can search, list and read notes. They can **suggest** edits, additions and new notes, but never change anything:
  every suggestion waits until you accept it, shown as added and removed lines. The replaced text stays in the history.
- They can also list tasks and habits, and suggest new ones, changing, ticking and deleting them. These are the same cards as in the AI chat.
- Hidden folders (`.obsidian`, where plugin code lives) are never available to apps.
- The Claude app needs the server on a public https:// address. Claude Code and Codex also work with a local one.
- The admin can turn connected apps off for the whole server.

## Community plugins

- Browse Obsidian's official plugin directory (12,000+ plugins) and install with one click. The server downloads
  the plugin's latest GitHub release into the vault's `.obsidian/plugins/`. Update and uninstall from the same page.
- Turn plugins on and off per vault, like in Obsidian (`community-plugins.json`). Each plugin's own settings tab
  shows up under Settings → Community plugins.
- Plugins add commands to the command palette (with their hotkeys), ribbon icons and status bar items. They can
  also add sidebar views, items in file menus and suggestions while you type. They can change how the editor and
  reading view look (e.g. Admonition boxes).
- Safety:
  - Only plugins from the official directory can be installed. Desktop-only plugins are refused.
  - Plugins run only in browsers where you allowed them.
  - The admin can stop installs server-wide.
- Tried with Calendar, Natural Language Dates, Admonition and Reading Time. Tag Wrangler loads, but its features
  act on Obsidian's own tag pane, which this app does not have.

## GitHub sync (per vault)

- Link a vault to a GitHub repository with a fine-grained personal access token (Contents: read and write).
  An empty repository works.
- **Two-way**, compatible with the Obsidian Git plugin:
  - Changes made here are committed to GitHub.
  - Commits made elsewhere (another device, Obsidian Git, github.com) come back here.
- **Conflicts**: if a note changed on both sides, this vault's version stays and GitHub's version is saved as
  `Name (conflict YYYY-MM-DD HHmm).md`. An edit wins over a delete.
- Each sync is one commit that only fast-forwards the branch, never a force-push. If someone pushes during a sync,
  the sync starts over.
- You can sync on demand ("Sync now", or the command palette command **GitHub: Sync now**) or automatically, from
  every 5 minutes to once a day.
- Tokens are stored encrypted and never returned by the API. The image does not need git installed.
- What is written in the vault **while a sync is running** is never overwritten: the sync looks again, and keeps both versions when both sides changed.
- The settings say that whoever can write to the repository can also change the community plugins of the vault.

## Linked servers (server-to-server sync)

- An admin links two or more Quanta servers:
  1. Create a key on one server.
  2. Enter that server's address and the key on the other.
- The server holding the key pulls the other server's changes, then pushes its own, so only it needs to reach the
  other (it can be behind NAT). Changes also travel across chains of servers (A ↔ B ↔ C).
- **Direction**, on either server: both ways, or one way for a backup.
  - The sending server refuses changes by itself, so nothing on the backup can change it.
  - The backup keeps deleted notes, vaults and accounts for 30 days. Users restore their own notes under *Settings → Vaults*.
  - Changes made on the backup stay there, with a warning. **Revert** makes it the same as the other server again.
- **Two-way sync** of accounts (email, password, disabled state), vaults, notes, folders and attachments.
  Every item keeps the same id on every server.
- Accounts with the same email on two servers become one account that sees the vaults from both servers. It has the password
  of the server that was linked to, and nobody is signed out by linking.
- **Conflicts**:
  - A note changed on both servers keeps both versions (a conflict copy).
  - An edit wins over a delete.
  - Two different new files with the same name both survive (one becomes `Name (2).md`).
- Deletions travel to the other servers.
- Not synced: admin rights, GitHub links, public links, connected apps and their suggestions, server settings and keys. An admin of a server is never deleted by another
  server.
- Keys are shown once and only their hash is stored. A warning appears when a link would not use HTTPS.
- A sync runs on the server, however long it takes. When a web proxy refuses large requests, smaller ones are sent, and only
  a file that is too large by itself is left out, with a warning.
- Both servers show the same sync time, and it can be changed on either one. The server without the key cannot reach the
  other, so that one asks it for news every 20 seconds.
- An icon in the left bar syncs with the linked servers at once, for admins, on both servers. A red dot shows that the last sync failed.
- You can sync on demand or on a schedule. Each link shows its last sync time and result.

## Deployment

- One Docker image (`ghcr.io/cloudcodes-uk/quanta-vault`) for `linux/amd64` and `linux/arm64`, with the Next.js frontend and the .NET API.
  The API is reached through `/api` on the same origin.
- **SQLite** (default, in the `/data` volume) or **PostgreSQL**, chosen with `Database__Provider`.
- Database migrations run automatically on startup for both databases.
- The container starts as root only to fix ownership of `/data`, then runs as an unprivileged user.
- Encryption keys (login cookies and stored tokens) are kept in `/data/keys`, so restarts don't sign anyone out.
- Settings come from environment variables: database, sign-ups, secure cookie, migrations, GitHub sync default.
- Compose examples for SQLite and PostgreSQL are in [docs/deployment.md](docs/deployment.md).
- **API documentation:** an OpenAPI description at `/api/openapi/v1.json` and a Swagger UI at `/api/docs` to browse and try every route,
  grouped by feature. The UI ships its own files, so it needs no internet. `ApiDocs__Enabled=false` hides both.

## Built with

- Node.js 26, Next.js 16, React 19, CodeMirror 6, TypeScript.
- .NET 11, ASP.NET Core Identity, EF Core 11 (SQLite and Npgsql).

## Tests and CI

- 178 backend tests that run the real API against throw-away SQLite databases. They cover:
  - accounts, vaults, files, revisions and search
  - admin setup and the admin panel
  - GitHub sync, against an in-memory fake GitHub
  - server sync, with two real servers in one test
  - installing plugins, against a fake GitHub
  - public sharing and the version history
  - AI settings and requests, against a fake provider
  - connected AI apps, with the official MCP client
  - reading handwriting, against a fake provider
  - voice notes, with a stand-in for the speech model
  - live updates between open apps
- 183 frontend tests (Vitest) that run a test plugin through the plugin host and the `obsidian` API layer, and check
  what a public page shows, how versions are compared and how AI answers are put into a note.
- 29 tests of the Android app: signing in, the fingerprint with a stand-in for the sensor, and reminders.
- GitHub Actions:
  - runs the backend and frontend tests, type-check and lint
  - builds the image
  - smoke-tests the image on SQLite and on PostgreSQL
  - publishes to GHCR (and to Docker Hub once its secrets are added)
