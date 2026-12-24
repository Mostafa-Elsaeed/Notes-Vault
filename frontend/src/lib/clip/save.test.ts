import { describe, expect, it } from "vitest";
import { parsePageInfo } from "./save";

const file = (info: object) => `<!-- Saved by Notes Vault: ${JSON.stringify(info)} -->\n<!DOCTYPE html>`;

describe("what a saved page says about itself", () => {
  it("is read from its first line", () => {
    const info = { url: "https://a.example/x", view: "live", saved: "2026-12-24T10:00:00Z" };
    expect(parsePageInfo(file(info))).toEqual(info);
    expect(parsePageInfo(file({ url: "https://a.example/x", view: "other" }))).toMatchObject({ view: "saved", saved: "" });
  });
  it("is not trusted", () => {
    for (const url of ["javascript:alert(1)", "data:text/html,x", "/api/admin", 5]) expect(parsePageInfo(file({ url, view: "live" }))).toBeNull();
    expect(parsePageInfo("<!DOCTYPE html><p>")).toBeNull();
    expect(parsePageInfo("<!-- Saved by Notes Vault: {broken -->")).toBeNull();
  });
});
