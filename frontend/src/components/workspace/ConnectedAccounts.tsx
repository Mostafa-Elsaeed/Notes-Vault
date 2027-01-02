"use client";

// Accounts at Google and Microsoft, whose events can be changed from Quanta.

import { useState } from "react";
import { Plus } from "@/components/ui/appIcons";
import { isAndroidApp } from "@/lib/androidApp";
import { api, type CalendarAccount, type CalendarProvider, type OtherCalendar, PROVIDER_NAMES, type TaskSyncResult } from "@/lib/api";
import { changeCalendars } from "@/lib/calendar/feeds";
import { loadImported } from "@/lib/calendar/imported";
import { useFeature } from "@/lib/features";
import { useLoad } from "./AdminSettings";
import { OneCalendar } from "./OneCalendar";
import { Setting } from "./ui";
import { useWorkspace } from "./WorkspaceContext";

/** "1 added, 2 changed" — only the parts that happened. */
function syncSummary({ added, changed, removed }: TaskSyncResult): string {
  return [
    [added, "added"],
    [changed, "changed"],
    [removed, "removed"],
  ]
    .filter(([n]) => (n as number) > 0)
    .map(([n, word]) => `${n} ${word}`)
    .join(", ");
}

export function ConnectedAccounts({ calendars, problems }: { calendars: OtherCalendar[]; problems: Record<string, string> }) {
  const ws = useWorkspace();
  const taskSyncOn = useFeature("taskSync");
  const { data, error, reload } = useLoad(api.calendars.accounts);
  const [isBusy, setBusy] = useState(false);
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await work();
    } catch (problem) {
      ws.notice((problem as Error).message);
    }
    setBusy(false);
  };
  const connect = (provider: CalendarProvider) =>
    run(async () => {
      const { url } = await api.calendars.connect(provider);
      // What was just written must not get lost with the page.
      await ws.saves.flush();
      location.assign(url);
    });
  const syncTasks = (provider: CalendarProvider) =>
    run(async () => {
      // The latest edits to the notes must be saved before they are read for the sync.
      await ws.saves.flush();
      const result = await api.calendars.syncTasks(ws.vault.id);
      // A sync can bring in new tasks from Google or drop some, so the labels are read again.
      await loadImported(ws.vault.id).catch(() => {});
      if (result.needsSignIn) ws.notice("Connect Google again and allow Tasks, then sync.", { label: "Sign in again", run: () => void connect(provider) });
      else if (result.problem) ws.notice(result.problem);
      else if (result.added + result.changed + result.removed === 0) ws.notice("Your tasks and Google are already up to date.");
      else ws.notice(`Synced with Google: ${syncSummary(result)}.`);
    });
  const remove = async (account: CalendarAccount) => {
    const sure = await ws.askConfirm("Remove account", `Remove ${account.name} from Quanta? Its events are not shown here any more. In ${PROVIDER_NAMES[account.provider]} everything stays.`, "Remove");
    if (sure) await run(() => changeCalendars(() => api.calendars.disconnect(account.id)).finally(reload));
  };

  if (error) return <p className="setting-error">{error}</p>;
  if (!data) return null;
  const { providers, accounts } = data;
  return (
    <>
      <h3>Google and Outlook</h3>
      <p className="setting-item-description">With an account connected, you can sync tasks with it, and the events in its calendars show in Quanta.</p>
      {accounts.map((account) => (
        <section key={account.id} className="calendar-account" aria-label={account.name}>
          <Setting name={account.name} description={account.needsSignIn ? `${PROVIDER_NAMES[account.provider]} wants you to sign in again.` : PROVIDER_NAMES[account.provider]}>
            {providers.includes(account.provider) && !isAndroidApp() && (
              <button className={account.needsSignIn ? "mod-cta" : undefined} title={account.needsSignIn ? undefined : "Also looks for new calendars"} disabled={isBusy} onClick={() => void connect(account.provider)}>
                Sign in again
              </button>
            )}
            {taskSyncOn && account.provider === "google" && !account.needsSignIn && (
              <button disabled={isBusy} title="Sync tasks that have a date with Google, both ways" onClick={() => void syncTasks(account.provider)}>
                Sync tasks
              </button>
            )}
            <button disabled={isBusy} onClick={() => void remove(account)}>
              Remove
            </button>
          </Setting>
          {calendars.filter((c) => c.account === account.id).map((c) => (
            <OneCalendar key={c.id} calendar={c} problem={problems[c.id]} />
          ))}
        </section>
      ))}
      {providers.length > 0 && isAndroidApp() && <p className="setting-item-description">To connect an account, open Quanta in a browser. It works in this app then, too.</p>}
      {providers.length > 0 && !isAndroidApp() && (
        <div className="setting-actions">
          {providers.map((provider) => (
            <button key={provider} className="mod-icon-text" disabled={isBusy} onClick={() => void connect(provider)}>
              <Plus size={16} /> Connect {PROVIDER_NAMES[provider]}
            </button>
          ))}
        </div>
      )}
      {!providers.length && (
        <p className="setting-item-description">
          {ws.isAdmin ? "This server has to be registered with Google or Microsoft first. " : "The admin of this server has to set this up first. Until then, add a calendar by its address below."}
          {ws.isAdmin && (
            <button className="mod-link" onClick={() => ws.openSettings("admin-calendars")}>
              Set it up
            </button>
          )}
        </p>
      )}
    </>
  );
}
