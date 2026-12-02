import { z } from "zod";
import type { Usage } from "../services/llm.service.js";

const Config = z.object({
  maxIterations: z.number().int().min(1).max(50),
  defaultCostCapUsd: z.number().positive().max(5),
  maxRunMs: z.number().int().min(5_000),
  maxNoProgress: z.number().int().min(1),
  maxBlockedRepeats: z.number().int().min(1),
  observationMaxChars: z.number().int().min(200),
  traceMaxChars: z.number().int().min(100),
  turnMaxCompletionTokens: z.number().int().min(100),
  pricePerMillion: z.object({ input: z.number().nonnegative(), output: z.number().nonnegative() }),
});

export const AGENT = Config.parse({
  maxIterations: 15,
  defaultCostCapUsd: 0.1,
  maxRunMs: Number(process.env.AGENT_MAX_RUN_MS) || 120_000,
  maxNoProgress: 3,
  maxBlockedRepeats: 2,
  observationMaxChars: 4000,
  traceMaxChars: 500,
  turnMaxCompletionTokens: 1500,
  pricePerMillion: { input: 0.075, output: 0.3 },
});

export const costUsd = (u: Usage) =>
  (u.promptTokens * AGENT.pricePerMillion.input + u.completionTokens * AGENT.pricePerMillion.output) / 1_000_000;

export const reserveUsd = (lastPromptTokens: number) =>
  costUsd({ promptTokens: lastPromptTokens, completionTokens: AGENT.turnMaxCompletionTokens });