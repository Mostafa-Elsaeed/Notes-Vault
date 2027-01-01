import { describe, expect, it } from "vitest";
import { bytesToGb, gbToBytes } from "./quota";

const GB = 1024 ** 3;

describe("gbToBytes", () => {
  it("turns whole and fractional GB into bytes", () => {
    expect(gbToBytes("1")).toBe(GB);
    expect(gbToBytes("0.5")).toBe(Math.round(0.5 * GB));
    expect(gbToBytes(" 2 ")).toBe(2 * GB);
  });

  it("keeps 0 as no limit", () => {
    expect(gbToBytes("0")).toBe(0);
  });

  it("refuses what is not a number of zero or more", () => {
    expect(gbToBytes("abc")).toBe("invalid");
    expect(gbToBytes("-1")).toBe("invalid");
    expect(gbToBytes("")).toBe("invalid");
  });
});

describe("bytesToGb", () => {
  it("shows the GB of a byte size", () => {
    expect(bytesToGb(GB)).toBe("1");
    expect(bytesToGb(Math.round(0.5 * GB))).toBe("0.5");
    expect(bytesToGb(0)).toBe("0");
  });
});
