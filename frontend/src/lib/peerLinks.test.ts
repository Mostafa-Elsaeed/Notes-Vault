import { afterEach, expect, it, vi } from "vitest";
import { api, type PeerLink } from "@/lib/api";
import { syncAllPeers } from "./peerLinks";

afterEach(() => vi.restoreAllMocks());
const link = (id: string, direction: PeerLink["direction"]) => ({ id, name: id, direction, url: null }) as PeerLink;
const result = { received: 1, sent: 0, conflicts: 0, warnings: [], message: "1 received", accounts: [] };

it("syncs with every server it has a key for, also after one that fails", async () => {
  vi.spyOn(api.admin, "peers").mockResolvedValue({ serverId: "", serverName: "", links: [link("down", "outgoing"), link("in", "incoming"), link("up", "outgoing")] });
  const start = vi.spyOn(api.admin, "startPeerSync").mockImplementation(async (id) => ({
    running: false, received: 0, sent: 0, result: id === "up" ? result : null, error: id === "up" ? null : "Not there",
  }));
  const both = Promise.all([syncAllPeers(0), syncAllPeers(0)]);
  const [first, second] = await both;
  expect(first.map((o) => [o.link.id, o.error ?? o.result?.message])).toEqual([["down", "Not there"], ["up", "1 received"]]);
  expect(second).toEqual([]); // a second press while it runs
  expect(start).toHaveBeenCalledTimes(2);
});
