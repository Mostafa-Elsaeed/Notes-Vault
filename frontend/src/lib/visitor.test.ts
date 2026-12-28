import { describe, expect, it } from "vitest";
import { timeLeft } from "./visitor";

describe("the time a demo has left", () => {
  it("is in hours, and at the end in minutes", () => {
    const left = (minutes: number) => timeLeft(minutes * 60_000, 0);
    expect([left(24 * 60), left(95), left(60), left(1), left(-5)]).toEqual(["24 hours", "2 hours", "60 minutes", "1 minute", "0 minutes"]);
  });
});
