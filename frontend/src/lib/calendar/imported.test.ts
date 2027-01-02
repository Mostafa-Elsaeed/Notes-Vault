import { describe, expect, it } from "vitest";
import { providerIn } from "./imported";

describe("the provider a task came from", () => {
  const map = { "tasks/inbox/test google to quanta.md": "google" as const, "tasks/inbox/plan.md": "microsoft" as const };

  it("is found by the task's path", () => {
    expect(providerIn(map, "Tasks/Inbox/Test Google to quanta.md")).toBe("google");
    expect(providerIn(map, "Tasks/Inbox/Plan.md")).toBe("microsoft");
  });

  it("does not mind the letter case of the path", () => {
    expect(providerIn(map, "TASKS/INBOX/TEST GOOGLE TO QUANTA.MD")).toBe("google");
  });

  it("is null for a task the vault made itself", () => {
    expect(providerIn(map, "Tasks/Inbox/Mine.md")).toBeNull();
  });

  it("is null when nothing is loaded yet", () => {
    expect(providerIn(undefined, "Tasks/Inbox/Plan.md")).toBeNull();
  });
});
