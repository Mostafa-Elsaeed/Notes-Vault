import type { EventChange } from "@/lib/calendar/editing";
import type { CalendarEvent } from "./calendar/events";
// Thin typed client for the ASP.NET Core API (proxied under /api by next.config.ts).

export interface VaultInfo {
  id: string;
  name: string;
  createdAt: string;
}

export interface EntryStat {
  path: string;
  kind: "file" | "folder";
  size: number;
  ctime: number;
  mtime: number;
  version: number;
  binary: boolean;
}

export interface FileContent {
  path: string;
  content: string;
  size: number;
  ctime: number;
  mtime: number;
  version: number;
}

export interface RevisionInfo {
  id: string;
  createdAt: number;
  size: number;
}

/** What another device, sync or an AI app has changed in a vault. */
export interface VaultChange {
  /** The state of the vault after it. */
  at: string;
  changed: EntryStat[];
  renamed: { from: string; to: string }[];
  /** The list of files has to be loaded again. */
  relist: boolean;
}

export interface ReminderItem {
  /** Milliseconds since 1970. */
  at: number;
  title: string;
  /** The note that the task is in. */
  path: string;
  /** What it is from. The server holds it back while that is off, also when this vault is not open. */
  feature?: "tasks" | "habits" | "prayers" | "focus";
}

export interface VoiceStatus {
  enabled: boolean;
  model: string;
}

/** A recording on its way to text. */
export interface VoiceJob {
  id: string;
  vaultId: string;
  audioPath: string;
  notePath: string;
  status: "queued" | "downloading" | "transcribing" | "summarizing" | "ready" | "failed";
  /** Percent of the current stage. */
  progress: number;
  /** Why it failed, or what is missing although it worked. */
  message: string | null;
  result: string | null;
  transcriptPath: string | null;
  createdAt: number;
}

export interface VoiceAdmin {
  enabled: boolean;
  model: string;
  models: { id: string; name: string; description: string; bytes: number; downloaded: boolean }[];
}

export const CALENDAR_COLORS = ["blue", "green", "purple", "orange", "pink", "cyan", "red", "yellow"] as const;

/** A calendar that the user has elsewhere. Its address stays on the server. */
export interface OtherCalendar {
  id: string;
  name: string;
  color: string;
  host: string;
  /** Whether its events are shown. */
  isOn: boolean;
  /** The connected account it belongs to. Null for one that was added by its address. */
  account: string | null;
  canChange: boolean;
}

export type CalendarProvider = "google" | "microsoft";
export const PROVIDER_NAMES: Record<CalendarProvider, string> = { google: "Google", microsoft: "Outlook" };

/** An account at Google or Microsoft whose calendars are shown and changed here. */
export interface CalendarAccount {
  id: string;
  provider: CalendarProvider;
  /** Its email address. */
  name: string;
  needsSignIn: boolean;
}

/** What a sync of tasks to a connected account did. */
export interface TaskSyncResult {
  added: number;
  changed: number;
  removed: number;
  unchanged: number;
  /** The Google account has to allow Tasks before anything syncs. */
  needsSignIn: boolean;
  problem?: string | null;
}

/** The registration of this server with a provider. The secret stays there. */
export interface CalendarApp {
  provider: CalendarProvider;
  name: string;
  clientId: string | null;
  hasSecret: boolean;
  /** Given with the environment of the server. */
  isFixed: boolean;
}

/** A public link to a note, or to a folder with everything in it. */
export interface NoteShare {
  path: string;
  isFolder: boolean;
  token: string;
  hasPassword: boolean;
  createdAt: number;
}

export interface PublicNote {
  locked: boolean;
  title?: string | null;
  content?: string | null;
  modifiedAt?: number | null;
  /** Embed target as written in the note → address of the image. */
  images?: Record<string, string> | null;
  /** Of a shared folder: everything in it. */
  files?: PublicFile[] | null;
  /** Of a note in a shared folder: link target as written → id of the file. */
  links?: Record<string, string> | null;
}

export interface PublicFile {
  id: string;
  /** From the shared folder on. */
  path: string;
  modifiedAt: number;
}

export type AiProvider = "anthropic" | "openai" | "gemini" | "custom";
export type AiMode = "off" | "shared" | "personal";
export type BoardTask = "connections" | "gaps" | "document" | "ask";
export interface AiBoardRequest {
  task: BoardTask;
  text: string;
  notes: { path: string; text: string }[];
  /** A PNG in base64. */
  picture?: string;
  instruction?: string;
}

export type AiAction = "summarize" | "rewrite" | "actions" | "tags";

/** An AI connection as the server shows it: never with the key. */
export interface AiConnection {
  provider: AiProvider;
  baseUrl: string | null;
  model: string;
  hasKey: boolean;
}

export interface AiConnectionInput {
  provider: AiProvider;
  baseUrl?: string;
  model: string;
  /** Left out: keep the stored key. */
  apiKey?: string;
}

export interface AiStatus {
  mode: AiMode;
  available: boolean;
  provider: AiProvider | null;
  model: string | null;
  allowCustomUrl: boolean;
  own: AiConnection | null;
  /** Whether the AI may read handwriting, for search. */
  readHandwriting: boolean;
}

export interface AiAdmin {
  mode: AiMode;
  allowCustomUrl: boolean;
  shared: AiConnection | null;
}

export interface AiRun {
  action: AiAction;
  text: string;
  instruction?: string;
  knownTags?: string[];
}

/** How a saved web page opens. */
export type PageMode = "saved" | "live";

export interface AiChatRequest {
  messages: { role: "user" | "assistant"; content: string }[];
  notes: { path: string; text: string; modified: string }[];
  openNote: string | null;
  today: string;
  /** What the AI may propose to do; null for answers only. */
  agent: AgentKnows | null;
}

/** What is there already, for an AI that can do things. Without tasks or habits in this app, they are null. */
export interface AgentKnows {
  tasks: string[] | null;
  habits: string[] | null;
  lists: string[];
  routines: string[];
  folders: string[];
}

/** An AI app's access to one vault. */
export interface McpKey {
  id: string;
  name: string;
  vaultId: string;
  vaultName: string;
  canSuggest: boolean;
  createdAt: number;
  lastUsedAt: number | null;
}

/** A change an AI app asked for, waiting for a review. */
export interface Suggestion {
  id: string;
  path: string;
  isNew: boolean;
  reason: string | null;
  app: string;
  createdAt: number;
  /** Something for the browser to do, such as a new task: see lib/agent/actions.ts. Null for a change of a note. `path` is its title then. */
  action: string | null;
}

export interface SuggestionReview {
  id: string;
  path: string;
  before: string;
  /** null when it can no longer be applied; `problem` says why. */
  after: string | null;
  version: number;
  problem: string | null;
}

export interface SearchHit {
  path: string;
  snippet: string | null;
  /** The page of a PDF that the text is written on. */
  page?: number | null;
  /** The snippet is what the AI has read. */
  handwriting?: boolean;
}

export interface Me {
  id: string;
  email: string;
  isAdmin: boolean;
  /** Which features the admin has turned on. */
  features: Record<string, boolean>;
  /** Set for a demo account: when it is deleted. */
  demoUntil?: string | null;
}

/** How much the signed-in user stores, their limit and the size of each vault. */
export interface StorageStatus {
  /** Bytes stored across all of the user's vaults. */
  usedBytes: number;
  /** The user's limit in bytes; 0 means no limit. */
  limitBytes: number;
  /** The size of each vault the user owns, by id. */
  vaults: { id: string; bytes: number }[];
}

/** What the server tells everyone, also before signing in. */
export interface AuthOptions {
  allowRegistration: boolean;
  needsSetup: boolean;
  demo: boolean;
}

export interface AdminStats {
  users: number;
  demos: number;
  admins: number;
  disabledUsers: number;
  vaults: number;
  files: number;
  folders: number;
  storageBytes: number;
  database: string;
  version: string;
  startedAt: number;
  uptimeSeconds: number;
  allowRegistration: boolean;
  gitHubLinks: number;
  gitHubFailing: number;
}

export interface AdminUser {
  id: string;
  email: string;
  isAdmin: boolean;
  isDisabled: boolean;
  createdAt: number | null;
  lastSeenAt: number | null;
  vaults: number;
  files: number;
  storageBytes: number;
  /** This user's own storage limit in bytes; null uses the server default, 0 means no limit. */
  storageQuotaBytes: number | null;
}

export interface PluginListing {
  id: string;
  name: string;
  author: string;
  description: string;
  repo: string;
}

export interface PluginDirectory {
  enabled: boolean;
  plugins: PluginListing[];
}

export interface InstalledManifest {
  id: string;
  name: string;
  version: string;
  minAppVersion?: string;
  description?: string;
  author?: string;
  authorUrl?: string;
  isDesktopOnly?: boolean;
}

export interface ServerSettings {
  allowRegistration: boolean;
  gitHubSyncEnabled: boolean;
  peerSyncEnabled: boolean;
  pluginsEnabled: boolean;
  sharingEnabled: boolean;
  mcpEnabled: boolean;
  clipperEnabled: boolean;
  /** Default storage a user may have, in bytes; 0 means no limit. A user's own limit overrides it. */
  storageQuotaBytes: number;
}

/** Which way changes go between two servers, seen from this one. */
export type PeerFlow = "both" | "receive" | "send";

/** What was changed on this server while it only receives. The paths are the ones of the admin who asks. */
export interface LocalChanges {
  added: number;
  changed: number;
  deleted: number;
  paths: string[];
}

/** A file that one-way sync removed from this server, and that can be put back for a while. */
export interface KeptFile {
  id: string;
  vaultName: string;
  path: string;
  size: number;
  keptAt: number;
  until: number;
  reason: "deleted" | "reverted";
}

export interface PeerLink {
  id: string;
  name: string;
  direction: "incoming" | "outgoing";
  url: string | null;
  remoteName: string | null;
  intervalMinutes: number;
  createdAt: number;
  lastSyncAt: number | null;
  lastSyncOk: boolean | null;
  lastMessage: string | null;
  /** This server can start a sync and change its time: it runs the sync, or the other one listens to it. */
  canSteer: boolean;
  flow: PeerFlow;
  /** The other server has not taken the direction over yet. */
  flowPending: boolean;
  localChanges: LocalChanges | null;
}

export interface PeerOverview {
  serverId: string;
  serverName: string;
  links: PeerLink[];
}

export interface PeerSyncResult {
  received: number;
  sent: number;
  conflicts: number;
  warnings: string[];
  message: string;
  /** Emails with an account on both servers and different passwords: the other server's password counts now. */
  accounts: string[];
}

export interface PeerSyncStatus {
  running: boolean;
  received: number;
  sent: number;
  result: PeerSyncResult | null;
  error: string | null;
}

export interface GitHubLink {
  linked: boolean;
  owner?: string;
  repo?: string;
  branch?: string;
  intervalMinutes: number;
  repoUrl?: string;
  lastSyncAt?: number | null;
  lastSyncOk?: boolean | null;
  lastMessage?: string | null;
  lastCommitSha?: string | null;
}

export interface GitHubSyncResult {
  pulled: number;
  pushed: number;
  deletedLocally: number;
  deletedOnGitHub: number;
  conflicts: number;
  commitSha: string | null;
  warnings: string[];
  message: string;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function send(url: string, init?: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, {
      credentials: "same-origin",
      ...init,
      headers: init?.body && typeof init.body === "string" ? { "Content-Type": "application/json", ...init.headers } : init?.headers,
    });
  } catch (e) {
    if (init?.signal?.aborted) throw e;
    // The browser got no answer at all (offline, connection dropped, server restarting).
    throw new ApiError(0, "Could not reach the server. Check your connection and try again.");
  }

  if (!response.ok) {
    let message = response.statusText || `Request failed (${response.status})`;
    try {
      const problem = await response.json();
      message = problem.detail ?? problem.title ?? message;
      if (problem.errors) {
        message = Object.values(problem.errors as Record<string, string[]>).flat().join(" ");
      }
    } catch {
      /* not json */
    }
    throw new ApiError(response.status, message);
  }
  return response;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await send(url, init);

  if (response.status === 204 || response.headers.get("content-length") === "0") {
    return undefined as T;
  }
  const type = response.headers.get("content-type") ?? "";
  return (type.includes("json") ? response.json() : response.text()) as Promise<T>;
}

const json = (body: unknown) => JSON.stringify(body);
const q = (path: string) => encodeURIComponent(path);

export const api = {
  auth: {
    me: () => request<Me>("/api/auth/me"),
    options: () => request<AuthOptions>("/api/auth/options"),
    /** @param stay also after the browser was closed */
    login: (email: string, password: string, stay = true) =>
      request<void>(`/api/auth/login?${stay ? "useCookies" : "useSessionCookies"}=true`, { method: "POST", body: json({ email, password }) }),
    register: (email: string, password: string) =>
      request<void>("/api/auth/register", { method: "POST", body: json({ email, password }) }),
    logout: () => request<void>("/api/auth/logout", { method: "POST" }),
    startDemo: () => request<void>("/api/demo", { method: "POST" }),
    storage: () => request<StorageStatus>("/api/auth/storage"),
  },
  setup: (token: string, email: string, password: string) =>
    request<void>("/api/setup", { method: "POST", body: json({ token, email, password }) }),
  admin: {
    stats: () => request<AdminStats>("/api/admin/stats"),
    users: () => request<AdminUser[]>("/api/admin/users"),
    createUser: (user: { email: string; password: string; isAdmin: boolean }) =>
      request<{ id: string }>("/api/admin/users", { method: "POST", body: json(user) }),
    updateUser: (id: string, update: { isAdmin?: boolean; isDisabled?: boolean }) =>
      request<void>(`/api/admin/users/${id}`, { method: "PATCH", body: json(update) }),
    resetPassword: (id: string, password: string) =>
      request<void>(`/api/admin/users/${id}/password`, { method: "POST", body: json({ password }) }),
    setQuota: (id: string, bytes: number | null) =>
      request<void>(`/api/admin/users/${id}/quota`, { method: "PUT", body: json({ bytes }) }),
    deleteUser: (id: string) => request<void>(`/api/admin/users/${id}`, { method: "DELETE" }),
    settings: () => request<ServerSettings>("/api/admin/settings"),
    saveSettings: (settings: ServerSettings) =>
      request<ServerSettings>("/api/admin/settings", { method: "PUT", body: json(settings) }),
    setFeature: (id: string, on: boolean) => request<Record<string, boolean>>(`/api/admin/features/${id}`, { method: "PUT", body: json({ on }) }),
    ai: {
      get: () => request<AiAdmin>("/api/admin/ai"),
      update: (body: { mode: string; allowCustomUrl: boolean }) => request<AiAdmin>("/api/admin/ai", { method: "PUT", body: json(body) }),
      save: (body: AiConnectionInput) => request<AiConnection>("/api/admin/ai/connection", { method: "PUT", body: json(body) }),
      remove: () => request<void>("/api/admin/ai/connection", { method: "DELETE" }),
      models: (body: AiConnectionInput) => request<string[]>("/api/admin/ai/models", { method: "POST", body: json(body) }),
    },
    calendars: {
      get: () => request<CalendarApp[]>("/api/admin/calendars"),
      /** Without a secret, the one that is there stays. */
      save: (provider: CalendarProvider, app: { clientId: string; secret: string }) => request<CalendarApp[]>(`/api/admin/calendars/${provider}`, { method: "PUT", body: json(app) }),
      remove: (provider: CalendarProvider) => request<CalendarApp[]>(`/api/admin/calendars/${provider}`, { method: "DELETE" }),
    },
    voice: {
      get: () => request<VoiceAdmin>("/api/admin/voice"),
      save: (body: { enabled: boolean; model: string }) => request<VoiceAdmin>("/api/admin/voice", { method: "PUT", body: json(body) }),
    },
    peers: () => request<PeerOverview>("/api/admin/peers"),
    renameServer: (name: string) => request<PeerOverview>("/api/admin/peers/name", { method: "PUT", body: json({ name }) }),
    createPeerKey: (name: string) =>
      request<{ link: PeerLink; key: string }>("/api/admin/peers/keys", { method: "POST", body: json({ name }) }),
    connectPeer: (body: { url: string; key: string; name?: string; intervalMinutes: number; flow?: PeerFlow }) =>
      request<PeerLink>("/api/admin/peers/connect", { method: "POST", body: json(body) }),
    updatePeer: (id: string, body: { name?: string; intervalMinutes?: number; flow?: PeerFlow }) =>
      request<PeerLink>(`/api/admin/peers/${id}`, { method: "PATCH", body: json(body) }),
    deletePeer: (id: string) => request<void>(`/api/admin/peers/${id}`, { method: "DELETE" }),
    startPeerSync: (id: string) => request<PeerSyncStatus>(`/api/admin/peers/${id}/sync/start`, { method: "POST" }),
    revertPeer: (id: string) => request<PeerSyncStatus>(`/api/admin/peers/${id}/revert`, { method: "POST" }),
    peerSyncStatus: (id: string) => request<PeerSyncStatus>(`/api/admin/peers/${id}/sync/status`),
  },
  kept: {
    list: () => request<KeptFile[]>("/api/kept"),
    restore: (id: string) => request<{ vaultId: string; path: string }>(`/api/kept/${id}/restore`, { method: "POST" }),
    remove: (id: string) => request<void>(`/api/kept/${id}`, { method: "DELETE" }),
  },
  github: {
    get: (vaultId: string) => request<GitHubLink>(`/api/vaults/${vaultId}/github`),
    save: (vaultId: string, link: { repository: string; branch?: string; token?: string; intervalMinutes: number }) =>
      request<GitHubLink>(`/api/vaults/${vaultId}/github`, { method: "PUT", body: json(link) }),
    unlink: (vaultId: string) => request<void>(`/api/vaults/${vaultId}/github`, { method: "DELETE" }),
    sync: (vaultId: string) => request<GitHubSyncResult>(`/api/vaults/${vaultId}/github/sync`, { method: "POST" }),
  },
  vaults: {
    list: () => request<VaultInfo[]>("/api/vaults"),
    arrange: (ids: string[]) => request<VaultInfo[]>("/api/vaults/order", { method: "PUT", body: json({ ids }) }),
    create: (name: string) => request<VaultInfo>("/api/vaults", { method: "POST", body: json({ name }) }),
    rename: (id: string, name: string) =>
      request<VaultInfo>(`/api/vaults/${id}`, { method: "PATCH", body: json({ name }) }),
    remove: (id: string) => request<void>(`/api/vaults/${id}`, { method: "DELETE" }),
  },
  plugins: {
    directory: () => request<PluginDirectory>("/api/plugins/directory"),
    install: (vaultId: string, id: string) =>
      request<InstalledManifest>(`/api/vaults/${vaultId}/plugins`, { method: "POST", body: json({ id }) }),
  },
  ai: {
    status: () => request<AiStatus>("/api/ai"),
    save: (body: AiConnectionInput) => request<AiConnection>("/api/ai/connection", { method: "PUT", body: json(body) }),
    remove: () => request<void>("/api/ai/connection", { method: "DELETE" }),
    readHandwriting: (on: boolean) => request<void>("/api/ai/handwriting", { method: "PUT", body: json({ on }) }),
    models: (body: AiConnectionInput) => request<string[]>("/api/ai/models", { method: "POST", body: json(body) }),
    /** The answer is a stream; see runAi. */
    run: (body: AiRun, signal: AbortSignal) => send("/api/ai/run", { method: "POST", body: json(body), signal }),
    /** The answer is a stream; see readAnswer in lib/ai.ts. */
    board: (body: AiBoardRequest, signal: AbortSignal) => send("/api/ai/board", { method: "POST", body: json(body), signal }),
    /** The answer is a stream; see ask in lib/chat.ts. */
    chat: (body: AiChatRequest, signal: AbortSignal) => send("/api/ai/chat", { method: "POST", body: json(body), signal }),
  },
  /** Settings that are the same on all devices of the user: see lib/preferences.ts. */
  preferences: {
    get: () => request<Record<string, unknown>>("/api/preferences"),
    set: (name: string, value: unknown) => request<void>(`/api/preferences/${name}`, { method: "PUT", body: json({ value }) }),
  },
  calendars: {
    list: () => request<OtherCalendar[]>("/api/calendars"),
    add: (calendar: { url: string; name: string; color: string }) => request<OtherCalendar>("/api/calendars", { method: "POST", body: json(calendar) }),
    change: (id: string, patch: Partial<Pick<OtherCalendar, "name" | "color" | "isOn">>) => request<OtherCalendar>(`/api/calendars/${id}`, { method: "PUT", body: json(patch) }),
    remove: (id: string) => request<void>(`/api/calendars/${id}`, { method: "DELETE" }),
    /** The last day is not included. */
    events: (from: string, to: string) => request<{ events: CalendarEvent[]; problems: Record<string, string> }>(`/api/calendars/events?from=${from}&to=${to}`),
    addEvent: (calendar: string, event: EventChange) => request<void>(`/api/calendars/${calendar}/events`, { method: "POST", body: json(event) }),
    changeEvent: (calendar: string, id: string, change: EventChange) => request<void>(`/api/calendars/${calendar}/events?${new URLSearchParams({ event: id })}`, { method: "PATCH", body: json(change) }),
    deleteEvent: (calendar: string, id: string) => request<void>(`/api/calendars/${calendar}/events?${new URLSearchParams({ event: id })}`, { method: "DELETE" }),
    /** With the providers where people of this server can sign in. */
    accounts: () => request<{ providers: CalendarProvider[]; accounts: CalendarAccount[] }>("/api/calendars/accounts"),
    /** Gives the page of the provider to go to. */
    connect: (provider: CalendarProvider) => request<{ url: string }>("/api/calendars/accounts/connect", { method: "POST", body: json({ provider, address: location.origin }) }),
    finishConnect: (state: string, code: string) => request<CalendarAccount>("/api/calendars/accounts/finish", { method: "POST", body: json({ state, code }) }),
    disconnect: (account: string) => request<void>(`/api/calendars/accounts/${account}`, { method: "DELETE" }),
    /** Sends the vault's dated tasks to the connected Google account. */
    syncTasks: (vaultId: string) => request<TaskSyncResult>("/api/calendars/tasks/sync", { method: "POST", body: json({ vaultId }) }),
  },
  reminders: {
    /** Replaces those of a vault. */
    set: (vaultId: string, items: ReminderItem[]) => request<void>(`/api/vaults/${vaultId}/reminders`, { method: "PUT", body: json({ items }) }),
    push: () => request<{ publicKey: string; devices: number }>("/api/push"),
    addDevice: (device: PushSubscriptionJSON) => request<void>("/api/push/devices", { method: "POST", body: json(device) }),
    removeDevice: (endpoint: string) => request<void>("/api/push/devices/remove", { method: "POST", body: json({ endpoint }) }),
    test: (endpoint: string) => request<void>("/api/push/test", { method: "POST", body: json({ endpoint }) }),
  },
  handwriting: {
    /** The files that were read, with the version that was read. */
    list: (vaultId: string) => request<{ path: string; version: number }[]>(`/api/vaults/${vaultId}/handwriting`),
    /** Says which parts nobody has read yet. */
    sync: (vaultId: string, file: { path: string; version: number; parts: { key: string; page: number }[] }) =>
      request<{ missing: string[] }>(`/api/vaults/${vaultId}/handwriting/sync`, { method: "POST", body: json(file) }),
    /** The answer is a stream; see readAnswer in lib/ai.ts. */
    read: (vaultId: string, path: string, part: { key: string; page: number }, picture: Blob, signal: AbortSignal) =>
      send(`/api/vaults/${vaultId}/handwriting/read?path=${q(path)}&key=${part.key}&page=${part.page}`, { method: "POST", body: picture, signal }),
  },
  voice: {
    status: () => request<VoiceStatus>("/api/voice"),
    jobs: () => request<VoiceJob[]>("/api/voice/jobs"),
    add: (
      vaultId: string,
      body: { id: string; audioPath: string; notePath: string; language: string; speakers: boolean; summarize: boolean; converted: boolean },
    ) => request<VoiceJob>(`/api/vaults/${vaultId}/voice/jobs`, { method: "POST", body: json(body) }),
    /** A copy that the server can read, before the job is added. In parts, as proxies limit the size of a request. */
    sendConverted: async (id: string, sound: Blob) => {
      const size = 8 * 1024 * 1024;
      for (let from = 0; from < sound.size; from += size) {
        await request<void>(`/api/voice/converted/${id}?from=${from}`, { method: "PUT", body: sound.slice(from, from + size) });
      }
    },
    retry: (id: string) => request<void>(`/api/voice/jobs/${id}/retry`, { method: "POST" }),
    remove: (id: string) => request<void>(`/api/voice/jobs/${id}`, { method: "DELETE" }),
  },
  clip: {
    page: (url: string) => request<{ url: string; html: string }>("/api/clip/page", { method: "POST", body: json({ url }) }),
    /** The server picks the extension, and a free name when this one is taken. */
    image: (vaultId: string, body: { url: string; folder: string; name: string }) =>
      request<EntryStat>(`/api/vaults/${vaultId}/clip/image`, { method: "POST", body: json(body) }),
  },
  savedPages: {
    create: (vaultId: string, body: { url: string; folder: string; name: string; view: PageMode }) =>
      request<{ file: EntryStat; missing: number }>(`/api/vaults/${vaultId}/clip/saved-page`, { method: "POST", body: json(body) }),
    update: (vaultId: string, path: string) =>
      request<{ file: EntryStat; missing: number }>(`/api/vaults/${vaultId}/clip/saved-page/update`, { method: "POST", body: json({ path }) }),
    /** The page as it is now: opened from its site when that allows it, otherwise as a copy without scripts. */
    live: (url: string) =>
      request<{ url: string; framable: boolean; html: string | null }>("/api/clip/live", {
        method: "POST",
        body: json({ url, secure: location.protocol === "https:" }),
      }),
  },
  mcpKeys: {
    list: () => request<{ enabled: boolean; keys: McpKey[] }>("/api/mcp-keys"),
    create: (body: { name: string; vaultId: string; canSuggest: boolean }) =>
      request<{ info: McpKey; key: string }>("/api/mcp-keys", { method: "POST", body: json(body) }),
    remove: (id: string) => request<void>(`/api/mcp-keys/${id}`, { method: "DELETE" }),
  },
  suggestions: {
    list: (vaultId: string) => request<Suggestion[]>(`/api/vaults/${vaultId}/suggestions`),
    review: (vaultId: string, id: string) => request<SuggestionReview>(`/api/vaults/${vaultId}/suggestions/${id}`),
    accept: (vaultId: string, id: string, version: number) =>
      request<FileContent>(`/api/vaults/${vaultId}/suggestions/${id}/accept`, { method: "POST", body: json({ version }) }),
    reject: (vaultId: string, id: string) => request<void>(`/api/vaults/${vaultId}/suggestions/${id}`, { method: "DELETE" }),
  },
  shares: {
    list: (vaultId: string) => request<NoteShare[]>(`/api/vaults/${vaultId}/shares`),
    save: (vaultId: string, path: string, change: { password?: string; removePassword?: boolean }) =>
      request<NoteShare>(`/api/vaults/${vaultId}/shares`, { method: "PUT", body: json({ path, ...change }) }),
    remove: (vaultId: string, path: string) => request<void>(`/api/vaults/${vaultId}/shares?path=${q(path)}`, { method: "DELETE" }),
  },
  /** For visitors of a shared note: no sign-in. */
  publicShares: {
    read: (token: string) => request<PublicNote>(`/api/public/shares/${q(token)}`),
    /** What is in a shared folder. */
    readNote: (token: string, id: string) => request<PublicNote>(`/api/public/shares/${q(token)}/notes/${q(id)}`),
    fileUrl: (token: string, id: string) => `/api/public/shares/${q(token)}/files/${q(id)}`,
    unlock: (token: string, password: string) =>
      request<void>(`/api/public/shares/${q(token)}/unlock`, { method: "POST", body: json({ password }) }),
  },
  files: {
    list: (vaultId: string) => request<EntryStat[]>(`/api/vaults/${vaultId}/entries`),
    read: (vaultId: string, path: string) => request<FileContent>(`/api/vaults/${vaultId}/files?path=${q(path)}`),
    write: (vaultId: string, path: string, content: string, expectedVersion?: number, keepRevision = false, modified?: number) =>
      request<FileContent>(`/api/vaults/${vaultId}/files`, {
        method: "PUT",
        body: json({ path, content, expectedVersion, keepRevision, modified }),
      }),
    /** @param vaultIds Without one, all vaults. */
    zipUrl: (...vaultIds: string[]) => `/api/vaults/export?${vaultIds.map((id) => `vaultId=${id}`).join("&")}`,
    rawUrl: (vaultId: string, path: string) => `/api/vaults/${vaultId}/raw?path=${q(path)}`,
    /** @param options `modified`: when a new file was last changed, for one that is imported. */
    writeRaw: (vaultId: string, path: string, data: Blob | BufferSource, { expectedVersion, modified }: { expectedVersion?: number; modified?: number } = {}) =>
      request<EntryStat>(`/api/vaults/${vaultId}/raw?path=${q(path)}${expectedVersion === undefined ? "" : `&expectedVersion=${expectedVersion}`}${modified === undefined ? "" : `&modified=${modified}`}`, { method: "PUT", body: data }),
    createFolder: (vaultId: string, path: string) =>
      request<EntryStat>(`/api/vaults/${vaultId}/folders`, { method: "POST", body: json({ path }) }),
    rename: (vaultId: string, from: string, to: string) =>
      request<EntryStat>(`/api/vaults/${vaultId}/rename`, { method: "POST", body: json({ from, to }) }),
    remove: (vaultId: string, path: string) =>
      request<void>(`/api/vaults/${vaultId}/entries?path=${q(path)}`, { method: "DELETE" }),
    /** For a deleted file that was written again: its versions and its public link. */
    bringBack: (vaultId: string, path: string) => request<void>(`/api/vaults/${vaultId}/entries/bring-back`, { method: "POST", body: json({ path }) }),
    revisions: (vaultId: string, path: string) =>
      request<RevisionInfo[]>(`/api/vaults/${vaultId}/revisions?path=${q(path)}`),
    revision: (vaultId: string, id: string) =>
      request<{ id: string; createdAt: number; content: string }>(`/api/vaults/${vaultId}/revisions/${id}`),
    search: (vaultId: string, query: string) =>
      request<SearchHit[]>(`/api/vaults/${vaultId}/search?q=${q(query)}`),
  },
};
