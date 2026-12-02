import { AGENT } from "../config/agent.config.js";

export type StopReason = "max_iterations" | "cost_cap" | "timeout" | "no_progress" | "repeated_calls";

const sortKeys = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v !== null && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return Object.fromEntries(Object.keys(o).sort().map((k) => [k, sortKeys(o[k])]));
  }
  return v;
};
const canonical = (raw: string) => { try { return JSON.stringify(sortKeys(JSON.parse(raw))); } catch { return raw.trim(); } };

// Scope: one run with an immutable CV and job, so "same tool and arguments" is a fair definition of a repeat.
export class Guard {
  private succeeded = new Set<string>();
  private failures = new Map<string, number>();
  private turnBlocked = false;
  private blockedStreak = 0; // consecutive turns containing a blocked call
  private noProgress = 0;    // consecutive turns where the run state did not change

  key(tool: string, rawArgs: string) { return `${tool}:${canonical(rawArgs)}`; }

  beforeTurn(s: { iterations: number; costUsd: number; reserveUsd: number; costCapUsd: number }): StopReason | null {
    if (s.iterations >= AGENT.maxIterations) return "max_iterations";
    if (s.costUsd + s.reserveUsd >= s.costCapUsd) return "cost_cap";
    return null;
  }

  isRepeat(key: string) { return this.succeeded.has(key) || (this.failures.get(key) ?? 0) >= 2; }
  noteBlocked() { this.turnBlocked = true; }
  recordSuccess(key: string) { this.succeeded.add(key); }
  recordFailure(key: string) { this.failures.set(key, (this.failures.get(key) ?? 0) + 1); }

  afterTurn(progressed: boolean): StopReason | null {
    this.blockedStreak = this.turnBlocked ? this.blockedStreak + 1 : 0;
    this.turnBlocked = false;
    this.noProgress = progressed ? 0 : this.noProgress + 1;
    if (this.blockedStreak >= AGENT.maxBlockedRepeats) return "repeated_calls";
    if (this.noProgress >= AGENT.maxNoProgress) return "no_progress";
    return null;
  }
}