# Quanta (repository: Quanta-Vault)

Self-hosted, multi-user Markdown knowledge base modelled on Obsidian. One Docker image holds an ASP.NET Core server
with the API and the Next.js frontend, built as plain files. An Android app wraps the web app. The product is called **Quanta**; code and package names still
say *NotesVault* on purpose (see "Must not").

## Read when needed

| File | When |
| --- | --- |
| [docs/architecture.md](docs/architecture.md) | Before working on a feature: where its code is, how the parts interact |
| [docs/development.md](docs/development.md) | Running, configuration, migrations, data model, API routes, adding a feature |
| [docs/code-quality.md](docs/code-quality.md) | Before a refactoring, or before adding code to one of the large files |
| [finished-features.md](finished-features.md) / [future-features.md](future-features.md) | What the app does, exactly / what comes next |
| [docs/integrations.md](docs/integrations.md), [docs/deployment.md](docs/deployment.md), [docs/brand.md](docs/brand.md) | User-facing setup, hosting, colours and logo |

## Layout

```
backend/src/NotesVault.Api/<Feature>/      endpoints + services, one folder per feature (Vaults is the core)
backend/src/NotesVault.Data/               entities, NotesDbContext
backend/src/NotesVault.Migrations.{Sqlite,Postgres}/   generated, one project per database
backend/tests/NotesVault.Tests/            xUnit, the real app over HTTP on a throw-away SQLite file
frontend/src/app/                          routes: / (workspace), login, setup, s (public note, /s/<token>)
frontend/src/components/{workspace,editor}/   React UI, CodeMirror extensions
frontend/src/lib/                          logic without UI, tests next to the code
android/                                   Java, WebView wrapper, no libraries
```

## Commands

```bash
cd backend  && dotnet run --project src/NotesVault.Api --launch-profile http   # API on :5213
cd frontend && npm install && npm run dev                                      # app on :3000, passes /api on to :5213
cd backend  && dotnet test                                                     # all; takes minutes
cd backend  && dotnet test --filter "FullyQualifiedName~PeerSyncTests"         # one class
cd frontend && npm run lint && npm test && npm run build                       # what CI runs
cd frontend && npx vitest run src/lib/merge.test.ts                            # one file
```

Needs the .NET 11 SDK and Node.js 26. `dotnet ef`: run `dotnet tool restore` in `backend/` first.

## Must do

**Data and security**
- Look up everything by the signed-in owner. Another user's data answers **404**, not 403. Start from `VaultService` or its `GetVaultAsync`.
- Pass every path from outside through `VaultPath.Normalize`; compare paths by `VaultPath.Key` (frontend: `key()` in `lib/vault/paths.ts`).
- Call `VaultService.EnsureNotLockedAsync` (or filter by `LockedPrefixesAsync`) in every feature that reads, sends or publishes note content.
  Locked folders are encrypted in the browser and stay out of search, AI, MCP, sharing, voice notes and plugins.
- Encrypt stored secrets with `IDataProtectionProvider`, store issued keys only as a hash, and never return either from the API.
- Fetch addresses that users type only through `PublicWeb.CreateHandler` (it blocks private networks).
- Render note content only through `renderMarkdown` / `renderAnswer` in `lib/markdown.ts`, which sanitise with DOMPurify.
- Keep a way back when something is overwritten or deleted by a sync: a revision, a conflict copy or a kept file.

**Backend**
- Change `vault_entries` through tracked entities and `SaveChanges`. That sets the sync stamps, writes tombstones and announces live updates.
- After changing an entity, add a migration for **both** SQLite and PostgreSQL. Use only model features that work the same on both.
- Throw `VaultException` for expected errors: it becomes a problem response with a message for the user.
- Take the time from the injected `TimeProvider`; pass the `CancellationToken` on.
- Give work that can take longer than 30 seconds its own job with a status route (see `PeerSyncJobs`): web proxies cut long requests.

**Frontend**
- Call the API through `lib/api.ts`. Read and write files through `VaultStore`, and editor text through `SaveQueue`.
- Put logic into `lib/` with a test next to it; keep components for display.
- Check every screen at phone, tablet and desktop size, in the dark and light theme. Use the CSS variables of `globals.css`.
- Pages are plain files: nothing in `frontend/` may need Node.js when the app runs (see "The big picture" in `docs/architecture.md`).
- Read `frontend/AGENTS.md`: this Next.js version differs from what you may remember.

**Every feature**
- Give it a switch in both `Admin/Features.cs` and `lib/features.ts`. Turning it off hides it and never deletes data.
- Add tests, and update `finished-features.md` and the docs it touches. Move it out of `future-features.md`.

## Must not

- Do not change files with `ExecuteUpdate` / `ExecuteDelete` or raw SQL: other devices and linked servers would not notice.
  (`PeerMirror` does it once, on purpose, for a sync mark that nobody needs to hear about.)
- Do not edit an existing migration or the model snapshots by hand. Released servers have run them.
- Do not rename for the sake of the brand: cookie `notesvault.auth`, `notesvault.*` storage keys, namespaces, Android package
  `io.github.notesvault`, `nvp_` keys, the `nvlock1` format, the marker `<!-- Saved by Notes Vault: `. Users would lose sessions, settings or files.
- Do not break the peer protocol (`/api/peer/*`): linked servers are updated at different times. Add optional fields, and handle their absence.
- Do not add public API to, or drop signatures from, `lib/plugins/obsidian.ts` and `ui.ts` for the app's own needs. They mirror Obsidian's plugin API; unused parameters are intended.
- Do not edit generated files: `frontend/public/{excalidraw,pdfjs}`, `next-env.d.ts`, the marked blocks in `frontend/AGENTS.md`, `android/quanta.apk` (a signed release build).
- Do not commit keystores, passwords, `.env` or databases.
- Do not add a library for something small, and do not load anything from a CDN: the app has to work without internet.
- Do not let AI or connected apps change existing text on their own. They suggest; the user accepts. (Voice notes add the transcript the user asked for.)
- Do not make `Workspace.tsx`, `WorkspaceContext.tsx` or `PeerSyncService.cs` larger if the code can stand on its own.

## Style

- C#: tabs, file-scoped namespaces, primary constructors, records for DTOs, braces always, `Async` suffix.
- TypeScript: two spaces, double quotes, `strict`, no `any` outside `lib/plugins` and `lib/vault/events.ts`. Named exports.
- Comments say **why**, in short plain sentences. No commented-out code, no TODOs: open points go to `docs/code-quality.md`.
- Texts in the app are short and plain, and say what happened and what to do. Test names are sentences.

## Workflow

1. `git fetch`, then branch from `origin/dev`: `feature/…`, `fix/…`, `docs/…`.
2. Write the test that shows the bug or the behaviour, then the code.
3. Run all backend and frontend checks above. For UI, look at it in a browser too.
4. Push the branch and open a pull request into `dev`. When its checks pass, merge it with a merge commit, without asking.
   Never push to `dev` directly. Never touch `main`: no commit, merge, push or pull request. That is for the owner alone.
5. CI (`.github/workflows/docker.yml`) runs on pull requests, `dev` and `main`. When everything passes, it publishes the image: `:dev` from `dev`, `:latest` from `main`.
   Look at the run after a merge into `dev`, and repair what fails.

A test that fails only sometimes is a bug until shown otherwise: rows saved together share one time stamp, so their order is undefined unless sorted.
