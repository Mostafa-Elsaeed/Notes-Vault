"use client";

// Accounts at Google and Microsoft, whose events can be changed from Quanta.

import { useState } from "react";
import { Plus } from "@/components/ui/appIcons";
import { isAndroidApp } from "@/lib/androidApp";
import { api, type CalendarAccount, type CalendarProvider, type OtherCalendar, PROVIDER_NAMES } from "@/lib/api";
import { changeCalendars } from "@/lib/calendar/feeds";
import { useLoad } from "./AdminSettings";
import { OneCalendar } from "./OneCalendar";
import { Setting } from "./ui";
import { useWorkspace } from "./WorkspaceContext";

export function ConnectedAccounts({ calendars, problems }: { calendars: OtherCalendar[]; problems: Record<string, string> }) {
  const ws = useWorkspace();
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
      <p className="setting-item-description">With an account connected, you can also add, move and delete its events from Quanta.</p>
      {accounts.map((account) => (
        <section key={account.id} className="calendar-account" aria-label={account.name}>
          <Setting name={account.name} description={account.needsSignIn ? `${PROVIDER_NAMES[account.provider]} wants you to sign in again.` : PROVIDER_NAMES[account.provider]}>
            {providers.includes(account.provider) && !isAndroidApp() && (
              <button className={account.needsSignIn ? "mod-cta" : undefined} title={account.needsSignIn ? undefined : "Also looks for new calendars"} disabled={isBusy} onClick={() => void connect(account.provider)}>
                Sign in again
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
