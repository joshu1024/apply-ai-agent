import type { Prisma } from "@prisma/client";
import { z } from "zod";
import prisma from "../config/prisma.js";
import { AppError } from "../utils/AppError.js";
import { CVSchema } from "../services/cv.service.js";
import { StoredJobSchema } from "../services/job.service.js";
import { chatWithTools } from "../services/llm.service.js";
import { runLoop, type Store } from "./loop.js";
import { tools } from "./tools.js";
import type { AgentData } from "./types.js";

const AgentDataSchema = z.object({
  cv: CVSchema.optional(),
  job: StoredJobSchema.optional(),
  jobPageText: z.string().optional(),
});

export const runAgent = async (runId: string) => {
  // Atomic claim: only one caller can move queued -> running.
  const claimed = await prisma.agentRun.updateMany({ where: { id: runId, status: "queued" }, data: { status: "running" } });
  if (claimed.count === 0) return { status: "skipped" as const };

  const run = await prisma.agentRun.findUniqueOrThrow({ where: { id: runId } });
  const parsedState = AgentDataSchema.safeParse(run.state ?? {});
  const state: AgentData = parsedState.success ? parsedState.data : {}; // never trust stored JSON via a cast

  const last = await prisma.traceEvent.aggregate({ where: { runId }, _max: { seq: true } });
  let seq = (last._max.seq ?? -1) + 1;

  const store: Store = {
    event: async (e) => {
      await prisma.traceEvent.create({
        data: { runId, seq: seq++, type: e.type, tool: e.tool ?? null, data: e.data as Prisma.InputJsonValue, durationMs: e.durationMs ?? null },
      });
    },
    checkpoint: async (p) => {
      await prisma.agentRun.update({
        where: { id: runId },
        data: { iterations: p.iterations, tokensUsed: p.tokens, costUsd: p.costUsd, state: p.state as Prisma.InputJsonValue },
      });
    },
  };

  try {
    const res = await runLoop({
      llm: chatWithTools,
      tools,
      store,
      costCapUsd: run.costCapUsd,
      ctx: { userId: run.userId, runId, cvText: run.cvText, jobText: run.jobText, jobUrl: run.jobUrl, state },
    });
    await prisma.agentRun.update({ where: { id: runId }, data: { status: res.status, stopReason: res.reason, finishedAt: new Date() } });
    return res;
  } catch (err) {
    console.error("run_failed", { runId, error: err instanceof Error ? err.name : "unknown" });
    const message = err instanceof AppError ? err.message : "The agent hit an unexpected error.";
    await store.event({ type: "error", data: { message } }).catch(() => undefined);
    const latest = await prisma.agentRun
      .update({ where: { id: runId }, data: { status: "failed", error: message, finishedAt: new Date() }, select: { iterations: true, costUsd: true } })
      .catch(() => null);
    // Report the progress that was already checkpointed, not zero.
    return { status: "failed" as const, reason: null, iterations: latest?.iterations ?? 0, costUsd: latest?.costUsd ?? 0 };
  }
};