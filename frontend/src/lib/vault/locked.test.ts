import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeServer } from "@/lib/plugins/test/fakeServer";
import * as crypto from "./crypto";
import { VaultStore } from "./VaultStore";

// The real cost takes a second for every passphrase.
vi.mock("@noble/hashes/scrypt.js", async (original) => {
  const real = await original<typeof import("@noble/hashes/scrypt.js")>();
  return { ...real, scryptAsync: (p: Uint8Array, s: Uint8Array, o: object) => real.scryptAsync(p, s, { ...o, N: 16 } as never) };
});

const PASS = "correct horse";
const bytes = new Uint8Array([137, 80, 78, 71, 0, 1, 2]);

describe("encryption", () => {
  it("opens with the right key only, and notices changes", async () => {
    const { key, file } = await crypto.makeLock("Café au lait");
    const text = "\uFEFF# سر 🔒\r\n";
    const sealed = crypto.encryptText(key, text);
    expect(sealed).not.toBe(crypto.encryptText(key, text));
    // Typed on another keyboard: "e" and a separate accent.
    const opened = await crypto.openLock(file, "Cafe\u0301 au lait");
    expect(crypto.decryptText(opened, sealed)).toBe(text);
    await expect(crypto.openLock(file, "Cafe au lait")).rejects.toThrow(crypto.WrongPassphrase);
    const changed = sealed.slice(0, 60) + (sealed[60] === "A" ? "B" : "A") + sealed.slice(61);
    expect(() => crypto.decryptText(opened, changed)).toThrow("damaged");
    const big = new Uint8Array(200_000).fill(7);
    expect(crypto.decryptBytes(key, crypto.encryptBytes(key, big))).toEqual(big);
    expect(crypto.fromBase64(crypto.toBase64(big))).toEqual(big);
  });

  it("refuses lock files that would use up the memory", async () => {
    const { file } = await crypto.makeLock(PASS);
    await expect(crypto.openLock(file.replace(/"N": \d+/, '"N": 1073741824'), PASS)).rejects.toThrow("newer version");
    await expect(crypto.openLock("{}", PASS)).rejects.toThrow("damaged");
  });
});

describe("locked folders", () => {
  let server: FakeServer;
  const open = async () => {
    const vault = new VaultStore("v1", "Test");
    await vault.load();
    return vault;
  };
  const everything = () => [...server.items.values()].map((i) => i.content + new TextDecoder("latin1").decode(i.bytes ?? new Uint8Array())).join("\n");

  beforeEach(() => {
    server = new FakeServer();
    server.install();
    server.put("Open.md", "See [[Diary]] and [[Missing]]");
    server.put("Private/Diary.md", "secret one #hush");
    server.put("Private/Sub/Two.md", "secret two");
    server.put("Private/pic.png", "");
    server.items.get("Private/pic.png")!.bytes = bytes;
  });
  afterEach(() => vi.unstubAllGlobals());

  it("encrypts what is there and what is written later", async () => {
    const vault = await open();
    await vault.addLock("Private", PASS);
    await vault.modify("Private/Diary.md", "secret three");
    await vault.create("Private/New.md", "secret four");
    await vault.writeBytes("Private/new.bin", new TextEncoder().encode("secret five").buffer);
    expect(everything()).not.toContain("secret");
    expect(everything()).not.toContain("PNG");
    expect(await vault.readBytes("Private/pic.png")).toEqual(bytes);

    // Another page: closed until the passphrase is entered.
    const other = await open();
    expect(other.getFiles().map((f) => f.path)).toEqual(["Open.md"]);
    expect(other.cachedRead("Private/Diary.md")).toBeUndefined();
    await expect(other.read("Private/Diary.md")).rejects.toThrow("locked");
    await expect(other.create("Private/x.md", "x")).rejects.toThrow("locked");
    // The link still leads to the note, so a click does not make a second one.
    expect(other.getFirstLinkpathDest("Diary", "Open.md")?.path).toBe("Private/Diary.md");
    await expect(other.unlock("Private", "wrong passphrase")).rejects.toThrow("not right");
    expect(other.isClosed("Private/Diary.md")).toBe(true);
    await other.unlock("Private", PASS);
    expect(await other.read("Private/Diary.md")).toBe("secret three");
    expect(new TextDecoder().decode(await other.readBytes("Private/new.bin"))).toBe("secret five");
    expect(other.getTags()).toEqual([]);
  });

  it("forgets the text when it is locked, but not when saving fails", async () => {
    const vault = await open();
    await vault.addLock("Private", PASS);
    expect(await vault.lock("Private", async () => false)).toBe(false);
    expect(vault.cachedRead("Private/Diary.md")).toContain("secret");
    // The views save while the folder is closing.
    expect(await vault.lock("Private", async () => (await vault.modify("Private/Diary.md", "last words"), true))).toBe(true);
    expect(vault.cachedRead("Private/Diary.md")).toBeUndefined();
    expect(vault.hasOpenFolders()).toBe(false);
    await vault.unlock("Private", PASS);
    expect(vault.cachedRead("Private/Diary.md")).toBe("last words");
  });

  it("encrypts readable files that came in while it was locked", async () => {
    await (await open()).addLock("Private", PASS);
    server.put("Private/From GitHub.md", "secret from outside");
    const vault = await open();
    await vault.unlock("Private", PASS);
    expect(everything()).not.toContain("secret");
    expect(vault.cachedRead("Private/From GitHub.md")).toBe("secret from outside");
  });

  it("changes the passphrase", async () => {
    const vault = await open();
    await vault.addLock("Private", PASS);
    await expect(vault.changePassphrase("Private", "nope", "another one")).rejects.toThrow("not right");
    await vault.changePassphrase("Private", PASS, "another one");
    const other = await open();
    await expect(other.unlock("Private", PASS)).rejects.toThrow("not right");
    await other.unlock("Private", "another one");
    expect(other.cachedRead("Private/Diary.md")).toContain("secret one");
  });

  it("removes the lock", async () => {
    const before = everything();
    const vault = await open();
    await vault.addLock("Private", PASS);
    await vault.lock("Private", async () => true);
    await expect(vault.removeLock("Private", "nope")).rejects.toThrow("not right");
    await vault.removeLock("Private", PASS);
    expect(everything()).toBe(before);
    expect(vault.lockOf("Private/Diary.md")).toBeNull();
    expect(vault.cachedRead("Private/Diary.md")).toContain("secret one");
  });

  it("encrypts and decrypts what is moved in and out", async () => {
    server.put("Work/a.md", "secret plan");
    server.put("Work/Deep/b.md", "secret too");
    const vault = await open();
    await vault.addLock("Private", PASS);
    await vault.rename("Work", "Private/Work");
    expect(everything()).not.toContain("secret");
    expect(vault.exists("Work")).toBe(false);
    expect(vault.cachedRead("Private/Work/Deep/b.md")).toBe("secret too");
    await vault.rename("Private/pic.png", "pic.png");
    expect(server.items.get("pic.png")!.bytes).toEqual(bytes);
    await vault.rename("Private/Work/a.md", "a.md");
    expect(server.read("a.md")).toBe("secret plan");
    // The folder itself takes its lock along, and stays open.
    await vault.rename("Private", "Mine");
    expect(await vault.refresh("Mine/Diary.md")).toContain("secret one");
    await expect(vault.addLock("Mine/Sub", PASS)).rejects.toThrow("inside another");
    await vault.addLock("Other", PASS).catch(() => {});
    await vault.lock("Mine", async () => true);
    await expect(vault.rename("a.md", "Mine/a.md")).rejects.toThrow("locked");
    expect(server.read("a.md")).toBe("secret plan");
  });
});
