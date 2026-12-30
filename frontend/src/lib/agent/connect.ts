// How each AI app is connected to a vault. See docs/integrations.md.

export type AiApp = "claude-code" | "codex" | "claude" | "other";

export interface Step {
  text: string;
  copy?: { label: string; value: string }[];
}

interface Info {
  id: AiApp;
  label: string;
  /** For its key. */
  name: string;
  /** It connects from its provider's servers, and not from the user's computer. */
  isOnline?: boolean;
  steps: (address: string, key: string) => Step[];
}

const TRY = "\u201cPlan my trip to Rome in Quanta: a note, and tasks with days\u201d";

export const AI_APPS: Info[] = [
  {
    id: "claude-code",
    label: "Claude Code (on your computer)",
    name: "Claude Code",
    steps: (address, key) => [
      { text: "Run this in a terminal on the computer where Claude Code is installed:", copy: [{ label: "Command", value: `claude mcp add --scope user --transport http quanta ${address} --header "Authorization: Bearer ${key}"` }] },
      { text: `Start claude there and say what you want, for example ${TRY}.` },
    ],
  },
  {
    id: "codex",
    label: "Codex (on your computer)",
    name: "Codex",
    steps: (address, key) => [
      {
        text: "Add this at the end of the file .codex/config.toml in your home folder. Make the file if it is not there:",
        copy: [{ label: "Settings", value: `[mcp_servers.quanta]\nurl = "${address}"\nhttp_headers = { "Authorization" = "Bearer ${key}" }` }],
      },
      { text: `Start codex and say what you want, for example ${TRY}.` },
    ],
  },
  {
    id: "claude",
    label: "Claude app (web, desktop and phone)",
    name: "Claude",
    isOnline: true,
    steps: (address, key) => [
      { text: "In Claude\u2019s settings, open Connectors and add a custom connector with this address:", copy: [{ label: "Address", value: address }] },
      { text: "Choose the sign-in method \u201cAPI key\u201d with the header \u201cauthorization\u201d, and paste the key:", copy: [{ label: "Key", value: key }] },
      { text: `Say what you want in a chat, for example ${TRY}.` },
    ],
  },
  {
    id: "other",
    label: "Another app with MCP, such as Cursor",
    name: "My app",
    steps: (address, key) => [
      {
        text: "Add an MCP server over HTTP in the app\u2019s settings, with this address and header:",
        copy: [
          { label: "Address", value: address },
          { label: "Header", value: `Authorization: Bearer ${key}` },
        ],
      },
    ],
  },
];

export const appOf = (id: AiApp) => AI_APPS.find((a) => a.id === id)!;
