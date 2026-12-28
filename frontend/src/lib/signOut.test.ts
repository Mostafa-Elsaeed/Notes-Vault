import { afterEach, expect, it, vi } from "vitest";
import { signOut } from "./signOut";

afterEach(() => vi.unstubAllGlobals());

const server = (status: number) => vi.stubGlobal("fetch", async () => new Response(status === 204 ? null : "{}", { status }));
const saves = () => ({ flush: vi.fn(async () => {}) });

it("saves first, and also works when the session is over already", async () => {
  for (const status of [204, 401]) {
    server(status);
    const s = saves();
    await signOut(s);
    expect(s.flush).toHaveBeenCalled();
  }
});

it("says so when the server is not there", async () => {
  server(404);
  await expect(signOut(saves())).rejects.toThrow();
});
