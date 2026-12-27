import { afterEach, expect, it, vi } from "vitest";
import { api, ApiError, type PeerSyncStatus } from "@/lib/api";
import { accountsText, serverLabel, syncPeer } from "./peerSync";

const at = (received: number, more: Partial<PeerSyncStatus> = {}): PeerSyncStatus => ({ running: true, received, sent: 0, result: null, error: null, ...more });
const result = { received: 5, sent: 0, conflicts: 0, warnings: [], message: "5 received", accounts: [] };
afterEach(() => vi.restoreAllMocks());

it("waits for the end, also when the connection is lost for a moment", async () => {
  vi.spyOn(api.admin, "startPeerSync").mockResolvedValue(at(0));
  vi.spyOn(api.admin, "peerSyncStatus")
    .mockResolvedValueOnce(at(3))
    .mockRejectedValueOnce(new ApiError(0, "offline"))
    .mockResolvedValueOnce(at(5, { running: false, result }));
  const seen: number[] = [];
  expect(await syncPeer("x", (s) => seen.push(s.received), 0)).toBe(result);
  expect(seen).toEqual([0, 3, 3]);
});

it("passes on what went wrong", async () => {
  vi.spyOn(api.admin, "startPeerSync").mockResolvedValue(at(0));
  const status = vi.spyOn(api.admin, "peerSyncStatus").mockResolvedValue(at(0, { running: false, error: "No key" }));
  await expect(syncPeer("x", undefined, 0)).rejects.toThrow("No key");
  status.mockRejectedValue(new ApiError(401, "Unauthorized"));
  await expect(syncPeer("x", undefined, 0)).rejects.toThrow("Unauthorized");
});

it("calls a server without a name by its address", () => {
  expect(serverLabel({ name: "Quanta", url: "https://notes.example.com/x" })).toBe("notes.example.com");
  expect(serverLabel({ name: "Home", url: "https://notes.example.com" })).toBe("Home");
});

it("names the accounts that became one", () => {
  expect(accountsText([], "Home")).toBeNull();
  expect(accountsText(["a@b.c"], "Home")).toContain("password from Home");
});
