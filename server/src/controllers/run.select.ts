import type { Prisma } from "@prisma/client";

// Only these columns ever leave the database layer. New columns stay private by default.
export const runSelect = {
  id: true, status: true, stopReason: true, error: true,
  iterations: true, tokensUsed: true, costUsd: true, costCapUsd: true,
  createdAt: true, finishedAt: true,
} satisfies Prisma.AgentRunSelect;

export const eventSelect = {
  seq: true, type: true, tool: true, data: true, durationMs: true, createdAt: true,
} satisfies Prisma.TraceEventSelect;