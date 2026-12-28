# Code quality

An audit of 27 December 2026, and the list of open points. Read it before a refactoring. When you fix a point, remove it here; when you
find one that you do not fix, add it. Line counts are from the audit.

## Verdict

The codebase is healthy: clear feature folders, a strong service core, good names, comments that give reasons, and tests that run the real app.
The weak side is **size**: a few files do too much, and they are the ones that change most. There is no `TODO` in the backend, and
no note content is shown without sanitising it.

| Area | Rating | Why |
| --- | --- | --- |
| Naming, comments, errors | Good | One error type becomes one response format. Messages are written for users |
| Backend structure | Good | A folder per feature, thin endpoints. Some circular dependencies |
| Data safety | Good | Versions, three-way merges, conflict copies, isolation between users is tested |
| Function and file size | Weak | See 1 to 4 |
| Backend tests | Good | Over 130 test methods against real HTTP and real migrations. PostgreSQL gets only a smoke test |
| Frontend tests | Mixed | `lib/` is covered well; React components have no tests |

## SOLID

| Principle | State |
| --- | --- |
| Single responsibility | Held by most services and all of `lib/`. Broken by `PeerSyncService`, `VaultService`, `VaultStore`, `Workspace.tsx`, `Board.tsx` |
| Open/closed | Good for features and settings sections. `AiClient` chooses the provider with `if`: fine for two protocols, not for a third |
| Liskov | Little inheritance, nothing to fix. Keep it that way |
| Interface segregation | Broken by the `Workspace` context: 50 members, and every component gets all of them |
| Dependency inversion | Deliberately pragmatic: concrete services are injected, and replaced at the HTTP edge in tests. Do **not** add an interface for each service. Add one when there is a second implementation, as with `ISpeechEngine` |

## Open points, most useful first

1. **`PeerSyncService.RunAsync` (247 lines) and its class (973).** Pull, push and compare are in one method, and links, keys, the protocol and
   the HTTP client in one class. Split into a `PeerClient` (HTTP, splitting of large requests), a `PeerLinkService` (links, keys, direction) and
   `PullAsync` / `PushAsync` / `CompareAsync`. `PeerSyncTests` and `OneWaySyncTests` cover the behaviour well enough to do this safely.
2. **`Workspace.tsx`: a component of 963 lines**, with a `useMemo` of 463 lines for all actions. Move out one group at a time, as hooks or plain
   functions: tabs and history, files (create, rename, move, delete), quotes, commands, drawers.
3. **`WorkspaceContext`** gives everything to everybody, so any change draws many components again. Split it into files, layout and dialogs, together with 2.
4. **`Board.tsx` (`Board` 658 lines), `PdfInk.tsx` (`useInkSurface` 357).** Pointer handling, palm detection and drawing are mixed with React.
   Continue what `lib/board/fingers.ts` and `lib/board/ink.ts` started, so that it can be tested.
5. **No tests on PostgreSQL** apart from a smoke test in CI that writes one note. Run the API tests against it as well, at least the sync tests.
6. **No component tests.** UI is checked by hand in a browser. A few Playwright tests in the repository (sign in, write, lock, link two servers) would
   catch the most.
7. **Many first writes into a new folder at once** can make one of them fail with a uniqueness error, because each tries to create the folder
   (`VaultService.EnsureFoldersAsync`). Try once more after `DbUpdateException`, as `PeerApplier.RunAsync` does.
8. **The two feature lists** (`Admin/Features.cs`, `lib/features.ts`) are kept the same by hand; a test compares them. `ServerSettingsDto` still has
   its own switches for six features from before the list existed; the app should use only `/api/admin/features`.
9. **Small helpers exist more than once:** `Ms(DateTime)` in six files, `UserId(ClaimsPrincipal)` in three, free and conflict names in `PeerApplier`,
   `KeptFiles`, `GitHubSyncService` and `WebClipper`. Move them to one place (`VaultPath` for names) when you touch them.
10. **Circular dependencies between backend folders:** `Admin` ↔ `Vaults` (`VaultException`; the switch for handwriting search) and `Admin` ↔ `Ai`
    (`AiModes`). `Mcp` uses `PeerSyncService.HashKey`. Move `VaultException` and `HashKey` to a shared folder. The exception is used by all features, so its
    name is misleading, too.
11. **Two clocks:** `NotesDbContext`, `PluginInstaller` and `VoiceService` use `DateTime.UtcNow` instead of `TimeProvider`, so tests cannot move the time for them.
12. **`GitHubSyncService.RunAsync` (174 lines)** has the same shape as 1. Do it after 1, and only share code if it really is the same.
13. **`VaultStore` (974 lines)** also does folder locks. `lib/vault/crypto.ts` has the cryptography, but adding, opening and removing a lock could be a class of its own.
14. **18 exceptions to `react-hooks/exhaustive-deps`.** Most run something once on purpose, but only some say so. Give a reason with each new one, or use a ref.
15. **`globals.css` is one file for the whole app.** Its sections have headings. New parts in `components/ui`, `site`, `auth` and `landing` have
    CSS modules beside them, with the same variables. The dialogs of the workspace still use the global classes; move them over when you touch them.
16. **In the `[[` completion, the cursor stays before `]]`** when the brackets are already closed (`wikilinkCompletion` in `MarkdownEditor.tsx`).
17. **Unused pictures** from the Next.js template: `frontend/public/{file,globe,next,vercel,window}.svg`.

## Leave as it is

- `lib/plugins/obsidian.ts` (1880 lines) and `ui.ts` (1206): large and full of `any` and unused parameters, because they mirror another product's API.
- EF Core without a repository layer, and services without interfaces.
- `PageSnapshot`, `Transcriber`, `lib/code/detect.ts`: long, but one task, and tested.
- Static `Locks` in the sync services: right for one server process, which is the only way the app is deployed. Live updates and `PeerRequests` assume that, too.

## How to refactor here

- One point per pull request, without changing behaviour, and not mixed with a feature.
- First make sure that tests cover the behaviour. For UI without tests, write down what to check by hand, and check it.
- When a feature needs a large file, take the part you touch out of it first.
