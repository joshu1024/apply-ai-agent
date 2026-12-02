import { describe, it, expect } from "vitest";
import { RateGate } from "../utils/rateGate.js";

describe("RateGate", () => {
  it("lets requests through under the limit", () => {
    const g = new RateGate(1000, () => 0);
    g.reserve(400);
    expect(g.waitMs(500)).toBe(0);
  });
  it("waits until enough of the window has expired", () => {
    let t = 0;
    const g = new RateGate(1000, () => t);
    g.reserve(600);
    t = 10_000;
    g.reserve(300);
    t = 20_000;
    expect(g.waitMs(500)).toBe(40_000);
  });
  it("forgets entries older than a minute", () => {
    let t = 0;
    const g = new RateGate(1000, () => t);
    g.reserve(1000);
    t = 61_000;
    expect(g.waitMs(1000)).toBe(0);
  });
  it("lets an oversized request through once the window is empty", () => {
    expect(new RateGate(1000, () => 0).waitMs(5000)).toBe(0);
  });
  it("frees a released reservation", () => {
    const g = new RateGate(1000, () => 0);
    const s = g.reserve(900);
    g.release(s);
    expect(g.waitMs(900)).toBe(0);
  });
});