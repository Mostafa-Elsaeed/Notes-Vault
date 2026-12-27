import { describe, expect, it } from "vitest";
import { isMistyped } from "./password";

describe("repeating a password", () => {
  it("is quiet while it is still being typed, and when it is the same", () => {
    expect(["", "Secr", "Secret-1!"].map((r) => isMistyped("Secret-1!", r))).toEqual([false, false, false]);
  });

  it("points out a mistake at once", () => {
    expect(["Secx", "secret-1!", "Secret-1!!"].map((r) => isMistyped("Secret-1!", r))).toEqual([true, true, true]);
  });
});
