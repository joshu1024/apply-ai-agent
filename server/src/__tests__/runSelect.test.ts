// src/__tests__/runSelect.test.ts
import { describe, it, expect } from "vitest";
import { runSelect, eventSelect } from "../controllers/run.select.js";

describe("run responses", () => {
  it.each(["cvText", "jobText", "state", "userId", "jobUrl"])("never selects %s", (key) => {
    expect(Object.keys(runSelect)).not.toContain(key);
  });
  it("selects no raw event fields beyond the trace shape", () => {
    expect(Object.keys(eventSelect).sort()).toEqual(["createdAt", "data", "durationMs", "seq", "tool", "type"]);
  });
});