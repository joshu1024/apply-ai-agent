import { describe, it, expect } from "vitest";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { runLoop, type LoopDeps, type Store } from "../agent/loop.js";
import { executeToolSafely } from "../agent/executeToolSafely.js";
import { AppError } from "../utils/AppError.js";
import type { Tool, ToolContext } from "../agent/types.js";
import type { AssistantTurn, ChatMessage } from "../services/llm.service.js";
import type { CVData } from "../services/cv.service.js";
import type { ParsedJob } from "../services/job.service.js";

type TraceInput = Parameters<Store["event"]>[0];

const cv: CVData = { name: "A", skills: [], experience: [], education: [], seniorityLevel: "junior", yearsOfExperience: 1 };
const job: ParsedJob = {
  title: "T", company: null, location: null, employmentType: null, seniorityLevel: "junior",
  yearsExperienceRequired: null, salaryRange: null, requirements: [], responsibilities: [], techStack: [], notes: null,
};
const NoArgs = z.object({}).strict();
const FinishArgs = z.object({ summary: z.string() });

const turn = (calls: { name: string; args?: object }[], promptTokens = 100): AssistantTurn => {
  const toolCalls = calls.map((c) => ({ id: randomUUID(), name: c.name, rawArgs: JSON.stringify(c.args ?? {}) }));
  return {
    thought: null,
    toolCalls,
    usage: { promptTokens, completionTokens: 20 },
    raw: {
      role: "assistant",
      content: null,
      tool_calls: toolCalls.map((c) => ({ id: c.id, type: "function" as const, function: { name: c.name, arguments: c.rawArgs } })),
    },
  };
};

const scripted = (script: AssistantTurn[] | ((i: number) => AssistantTurn)) => {
  const seen: ChatMessage[][] = [];
  let i = 0;
  const llm: LoopDeps["llm"] = async (messages, _tools, o) => {
    seen.push(structuredClone(messages));
    const t = typeof script === "function" ? script(i++) : script[i++];
    if (!t) throw new Error(`Script exhausted: unexpected LLM call #${i}`);
    o.onUsage?.(t.usage); 
    return t;
  };
  return { llm, seen };
};

const memory = () => {
  const events: TraceInput[] = [];
  return { events, store: { event: async (e: TraceInput) => { events.push(e); }, checkpoint: async () => {} } };
};
const baseCtx = (): Omit<ToolContext, "signal" | "addUsage"> =>
  ({ userId: "u1", runId: "r1", cvText: "cv", jobText: "job", jobUrl: null, state: {} });
const fullCtx = (): ToolContext => ({ ...baseCtx(), signal: new AbortController().signal, addUsage: () => {} });

const mk = (name: string, run: Tool["run"], args: z.ZodType = NoArgs, retries = 0): Tool =>
  ({ name, description: name, parameters: { type: "object", properties: {} }, args, timeoutMs: 1000, retries, run });

const baseTools = (): Tool[] => [
  mk("parseCV", async (c) => { c.state.cv = cv; return { summary: "cv ok" }; }),
  mk("parseJob", async (c) => { c.state.job = job; return { summary: "job ok" }; }),
  mk("finish", async (c, a) => {
    const { summary } = FinishArgs.parse(a);
    if (!c.state.cv || !c.state.job) throw new AppError(409, "Cannot finish yet.");
    return { summary };
  }, FinishArgs),
];
const run = (llm: LoopDeps["llm"], tools: Tool[], extra: Partial<LoopDeps> = {}) =>
  runLoop({ llm, tools, store: memory().store, ctx: baseCtx(), costCapUsd: 1, backoffMs: 1, ...extra });

describe("agent loop", () => {
  it("finishes after the goal is met", async () => {
    const { llm } = scripted([turn([{ name: "parseCV" }, { name: "parseJob" }]), turn([{ name: "finish", args: { summary: "done" } }])]);
    expect(await run(llm, baseTools())).toMatchObject({ status: "done", iterations: 2 });
  });

  it("feeds a tool error back as an observation and keeps tool-call ids matched", async () => {
    let calls = 0;
    const tools = [...baseTools().filter((t) => t.name !== "parseJob"),
      mk("parseJob", async (c) => { if (calls++ === 0) throw new AppError(400, "No job text yet"); c.state.job = job; return { summary: "job ok" }; })];
    const { llm, seen } = scripted([turn([{ name: "parseCV" }, { name: "parseJob" }]), turn([{ name: "parseJob" }]), turn([{ name: "finish", args: { summary: "done" } }])]);
    expect((await run(llm, tools)).status).toBe("done");
    expect(seen[1].some((m) => m.role === "tool" && m.content?.includes("Error: No job text yet"))).toBe(true);
    const assistant = seen[1].find((m) => m.role === "assistant");
    expect(seen[1].filter((m) => m.role === "tool").map((m) => m.tool_call_id)).toEqual(assistant?.tool_calls?.map((c) => c.id));
  });

  it("refuses to finish before the goal is met", async () => {
    const { llm } = scripted([turn([{ name: "finish", args: { summary: "x" } }]), turn([{ name: "parseCV" }, { name: "parseJob" }]), turn([{ name: "finish", args: { summary: "x" } }])]);
    const m = memory();
    expect(await run(llm, baseTools(), { store: m.store })).toMatchObject({ status: "done", iterations: 3 });
    expect((m.events.find((e) => e.type === "observation")?.data as { ok: boolean }).ok).toBe(false);
  });

  it("stops processing the batch after a successful finish", async () => {
    let ran = 0;
    const tools = [...baseTools(), mk("extra", async () => { ran++; return { summary: "x" }; })];
    const { llm } = scripted([turn([{ name: "finish", args: { summary: "done" } }, { name: "extra" }])]);
    const r = await run(llm, tools, { ctx: { ...baseCtx(), state: { cv, job } } });
    expect(r.status).toBe("done");
    expect(ran).toBe(0);
  });

  it("rejects duplicate tool names", async () => {
    const { llm } = scripted([]);
    await expect(run(llm, [mk("a", async () => ({ summary: "" })), mk("a", async () => ({ summary: "" }))])).rejects.toThrow("Duplicate");
  });

  it("blocks repeated identical calls and stops the run", async () => {
    const { llm } = scripted(() => turn([{ name: "parseCV" }]));
    expect(await run(llm, baseTools())).toMatchObject({ status: "stopped", reason: "repeated_calls" });
  });

  it("stops at the cost cap", async () => {
    const { llm } = scripted(() => turn([{ name: "parseCV" }], 1_000_000));
    expect(await run(llm, baseTools(), { costCapUsd: 0.05 })).toMatchObject({ status: "stopped", reason: "cost_cap", iterations: 1 });
  });

  it("counts usage reported by a tool that then fails", async () => {
    const tools = [mk("work", async (c) => { c.addUsage({ promptTokens: 1_000_000, completionTokens: 0 }); throw new AppError(400, "bad"); })];
    const { llm } = scripted(() => turn([{ name: "work" }]));
    const r = await run(llm, tools, { costCapUsd: 0.05 });
    expect(r).toMatchObject({ status: "stopped", reason: "cost_cap" });
    expect(r.costUsd).toBeGreaterThan(0.05);
  });

  it("stops at the iteration limit when the state keeps changing", async () => {
    const Count = z.object({ n: z.number() });
    const tools = [mk("count", async (c, a) => { c.state.jobPageText = String(Count.parse(a).n); return { summary: "ok" }; }, Count)];
    const { llm } = scripted((i) => turn([{ name: "count", args: { n: i } }]));
    expect(await run(llm, tools, { costCapUsd: 10 })).toMatchObject({ status: "stopped", reason: "max_iterations", iterations: 15 });
  });

  it("stops when the run deadline passes and cancels the slow tool", async () => {
    let cancelled = false;
    const tools = [mk("slow", (c) => new Promise((_, reject) => c.signal.addEventListener("abort", () => { cancelled = true; reject(new Error("aborted")); }, { once: true })))];
    const { llm } = scripted(() => turn([{ name: "slow" }]));
    expect(await run(llm, tools, { maxRunMs: 30 })).toMatchObject({ status: "stopped", reason: "timeout" });
    expect(cancelled).toBe(true);
  });

  it("does not store argument values in the trace", async () => {
    const Secret = z.object({ secret: z.string() });
    const m = memory();
    const { llm } = scripted(() => turn([{ name: "t", args: { secret: "TOPSECRET" } }]));
    await run(llm, [mk("t", async () => ({ summary: "ok" }), Secret)], { store: m.store });
    expect(JSON.stringify(m.events)).not.toContain("TOPSECRET");
  });
});

describe("executeToolSafely", () => {
  it("rejects invalid arguments without running the tool", async () => {
    let ran = 0;
    const tool = mk("t", async () => { ran++; return { summary: "ok" }; }, z.object({ n: z.number() }));
    expect((await executeToolSafely(tool, "t", '{"n":"x"}', fullCtx(), { backoffMs: 1 })).ok).toBe(false);
    expect(ran).toBe(0);
  });
  it("returns a controlled failure for malformed JSON and unknown tools", async () => {
    expect((await executeToolSafely(mk("t", async () => ({ summary: "" })), "t", "{bad", fullCtx())).ok).toBe(false);
    expect(await executeToolSafely(undefined, "nope", "{}", fullCtx())).toMatchObject({ ok: false, attempts: 0 });
  });
  it("retries a temporary failure only when the tool allows it", async () => {
    let n = 0;
    const run = async () => { if (n++ === 0) throw new AppError(502, "upstream"); return { summary: "ok" }; };
    expect(await executeToolSafely(mk("t", run, NoArgs, 1), "t", "{}", fullCtx(), { backoffMs: 1 })).toMatchObject({ ok: true, attempts: 2 });
    n = 0;
    expect(await executeToolSafely(mk("t", run, NoArgs, 0), "t", "{}", fullCtx(), { backoffMs: 1 })).toMatchObject({ ok: false, attempts: 1 });
  });
  it("does not retry a permanent error", async () => {
    const tool = mk("t", async () => { throw new AppError(400, "bad"); }, NoArgs, 2);
    expect(await executeToolSafely(tool, "t", "{}", fullCtx(), { backoffMs: 1 })).toMatchObject({ ok: false, attempts: 1 });
  });
});