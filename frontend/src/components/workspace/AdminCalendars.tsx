"use client";

// Where whoever runs the server enters its registrations with Google and Microsoft, for connected calendars.

import { type ReactNode, useState } from "react";
import { api, type CalendarApp, type CalendarProvider } from "@/lib/api";
import { useLoad } from "./AdminSettings";
import { useWorkspace } from "./WorkspaceContext";
import { Setting } from "./ui";

/** The same as CalendarAccounts.ReturnPath of the server. */
const RETURN_PATH = "/calendar-account";

export function AdminCalendarSettings() {
  const { data, error, reload } = useLoad(api.admin.calendars.get);
  return (
    <>
      <h2>Google and Outlook</h2>
      <p className="setting-item-description">For Google task sync, and to show the calendars on a connected account. Google and Microsoft want to know this server first: you register it there once, and enter here what you get. Then everyone can connect their own account under Calendars.</p>
      {error && <p className="setting-error">{error}</p>}
      {data?.map((app) => (
        <App key={`${app.provider} ${app.clientId}`} app={app} onChanged={reload} />
      ))}
    </>
  );
}

function App({ app, onChanged }: { app: CalendarApp; onChanged: () => void }) {
  const { notice, askConfirm } = useWorkspace();
  const [clientId, setClientId] = useState(app.clientId ?? "");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const address = `${location.origin}${RETURN_PATH}`;
  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await work();
      notice(done);
      setSecret("");
      onChanged();
    } catch (problem) {
      notice((problem as Error).message);
    }
    setBusy(false);
  };
  const remove = async () => {
    if (await askConfirm(`Remove ${app.name}`, "Nobody can connect or change these calendars then. The accounts stay, and work again when you enter it again.", "Remove")) await run(() => api.admin.calendars.remove(app.provider), "Removed.");
  };
  return (
    <section aria-label={app.name}>
      <h3>{app.name}</h3>
      {app.isFixed ? (
        <Setting name="Client ID" description="Given with the environment variables of the server. It is changed there.">
          {app.clientId}
        </Setting>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => api.admin.calendars.save(app.provider, { clientId, secret }), "Saved.");
          }}
        >
          <Setting name="Address to come back to" description={address}>
            <button type="button" onClick={() => void navigator.clipboard.writeText(address).then(() => notice("Address copied."))}>
              Copy
            </button>
          </Setting>
          <Setting name="Client ID">
            <input aria-label={`Client ID of ${app.name}`} autoComplete="off" spellCheck={false} maxLength={500} required value={clientId} onChange={(e) => setClientId(e.target.value)} />
          </Setting>
          <Setting name="Client secret" description={app.hasSecret ? "One is there. This server keeps it encrypted." : undefined}>
            <input aria-label={`Client secret of ${app.name}`} type="password" autoComplete="new-password" maxLength={500} required={!app.hasSecret} placeholder={app.hasSecret ? "Unchanged" : ""} value={secret} onChange={(e) => setSecret(e.target.value)} />
          </Setting>
          <div className="setting-actions">
            {app.clientId && (
              <button type="button" className="mod-warning" disabled={busy} onClick={() => void remove()}>
                Remove
              </button>
            )}
            <button className="mod-cta" disabled={busy || !clientId.trim() || (!app.hasSecret && !secret.trim())}>
              Save
            </button>
          </div>
        </form>
      )}
      <div className="other-calendar-where">
        <details>
          <summary>How to register with {app.name === "Outlook" ? "Microsoft" : app.name}</summary>
          {STEPS[app.provider]}
        </details>
      </div>
    </section>
  );
}

const To = ({ url, children }: { url: string; children: string }) => (
  <a href={url} target="_blank" rel="noopener noreferrer">
    {children}
  </a>
);

const STEPS: Record<CalendarProvider, ReactNode> = {
  google: (
    <>
      <ol>
        <li>
          Open the <To url="https://console.cloud.google.com/apis/library/calendar-json.googleapis.com">Google Calendar API</To>, choose or create a project, and press Enable.
        </li>
        <li>
          In the <To url="https://console.cloud.google.com/auth/overview">Google Auth Platform</To>, give a name and an email address. For “Audience” take “External”, or “Internal” for people of one organization.
        </li>
        <li>Under “Clients”, create a client of the type “Web application”. As an authorized redirect URI, enter the address above.</li>
        <li>Copy the client ID and the client secret to here. Google shows the secret only once.</li>
        <li>Under “Audience”, publish the app. As long as it is in “Testing”, only the test users can sign in, and they have to do it again every 7 days.</li>
      </ol>
      <p>Until Google has verified the app, it warns people when they sign in.</p>
    </>
  ),
  microsoft: (
    <ol>
      <li>
        Open the <To url="https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade">app registrations</To> of Microsoft Entra, and press “New registration”.
      </li>
      <li>For the account types, take any Entra ID tenant together with personal Microsoft accounts.</li>
      <li>As a redirect URI, choose “Web” and enter the address above.</li>
      <li>Copy the “Application (client) ID” to here.</li>
      <li>Under “Certificates & secrets”, create a client secret, and copy its value, not its ID. It ends on the day that is shown there: enter a new one before.</li>
    </ol>
  ),
};
