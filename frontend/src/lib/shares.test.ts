import { describe, expect, it } from "vitest";
import { tokenIn } from "./shares";

describe("the token of a shared page", () => {
  it("is the part of the address after /s/", () => {
    expect(["/s/abc-DEF_1", "/s/abc/", "/s/", "/s"].map(tokenIn)).toEqual(["abc-DEF_1", "abc", "", ""]);
  });
});
