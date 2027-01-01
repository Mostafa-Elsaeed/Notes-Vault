import { describe, expect, it } from "vitest";
import { bytesToGb, gbToBytes, humanBytes, usageLevel, usagePercent } from "./quota";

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

describe("humanBytes", () => {
  it("picks a friendly unit", () => {
    expect(humanBytes(0)).toBe("0 B");
    expect(humanBytes(512)).toBe("512 B");
    expect(humanBytes(1024)).toBe("1 KB");
    expect(humanBytes(1536)).toBe("1.5 KB");
    expect(humanBytes(5 * 1024 ** 2)).toBe("5 MB");
    expect(humanBytes(1.3 * GB)).toBe("1.3 GB");
  });

  it("treats a missing or negative size as nothing", () => {
    expect(humanBytes(-5)).toBe("0 B");
    expect(humanBytes(Number.NaN)).toBe("0 B");
  });
});

describe("usagePercent", () => {
  it("is the share of the limit, capped at 100", () => {
    expect(usagePercent(0, 100)).toBe(0);
    expect(usagePercent(50, 100)).toBe(50);
    expect(usagePercent(150, 100)).toBe(100);
  });

  it("is 0 when there is no limit", () => {
    expect(usagePercent(500, 0)).toBe(0);
  });
});

describe("usageLevel", () => {
  it("warns near the limit and when full", () => {
    expect(usageLevel(10, 100)).toBe("ok");
    expect(usageLevel(80, 100)).toBe("near");
    expect(usageLevel(100, 100)).toBe("full");
    expect(usageLevel(120, 100)).toBe("full");
  });

  it("is always ok without a limit", () => {
    expect(usageLevel(999, 0)).toBe("ok");
  });
});
