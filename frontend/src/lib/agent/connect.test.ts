import { expect, it } from "vitest";
import { AI_APPS, appOf } from "./connect";

it("gives every app the address and the key", () => {
  for (const app of AI_APPS) {
    const all = JSON.stringify(app.steps("https://notes.example/api/mcp", "nv_key"));
    expect(all, app.id).toContain("https://notes.example/api/mcp");
    expect(all, app.id).toContain("nv_key");
  }
  expect(AI_APPS.filter((a) => a.isOnline).map((a) => a.id)).toEqual(["claude"]);
});

it("writes settings that Codex reads", () => {
  expect(appOf("codex").steps("https://a.b/api/mcp", "k")[0].copy![0].value).toBe('[mcp_servers.quanta]\nurl = "https://a.b/api/mcp"\nhttp_headers = { "Authorization" = "Bearer k" }');
});
