import { describe, expect, it } from "vitest";
import { isMistyped, passwordProblem } from "./password";

describe("repeating a password", () => {
  it("is quiet while it is still being typed, and when it is the same", () => {
    expect(["", "Secr", "Secret-1!"].map((r) => isMistyped("Secret-1!", r))).toEqual([false, false, false]);
  });

  it("points out a mistake at once", () => {
    expect(["Secx", "secret-1!", "Secret-1!!"].map((r) => isMistyped("Secret-1!", r))).toEqual([true, true, true]);
  });
});

describe("a new password", () => {
  it("is told what is still missing, by the rules of the server", () => {
    expect(passwordProblem("secret")).toBe("Still missing: 8 characters, upper case letter, digit, symbol.");
    expect(passwordProblem("Sup3r-secret!")).toBeNull();
    // Letters of other languages count as symbols on the server, too.
    expect(passwordProblem("Secret12é")).toBeNull();
  });
});
