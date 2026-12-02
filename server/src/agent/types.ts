import type { z } from "zod";
import type { CVData } from "../services/cv.service.js";
import type { ParsedJob } from "../services/job.service.js";
import type { Usage } from "../services/llm.service.js";

export type TraceType = "thought" | "tool_call" | "observation" | "guardrail" | "finish" | "error";
export type AgentData = { cv?: CVData; job?: ParsedJob; jobPageText?: string };

export type ToolContext = {
  userId: string;
  runId: string;
  cvText: string;
  jobText: string | null;
  jobUrl: string | null;
  state: AgentData;
  signal: AbortSignal;
  addUsage: (u: Usage) => void;
};

export type ToolResult = { summary: string };

export type Tool = {
  name: string;
  description: string;
  parameters: object;
  args: z.ZodType;
  timeoutMs: number;
  retries: number;
  run: (ctx: ToolContext, args: unknown) => Promise<ToolResult>;
};

export const defineTool = <S extends z.ZodType>(def: {
  name: string;
  description: string;
  parameters: object;
  args: S;
  timeoutMs: number;
  retries?: number;
  run: (ctx: ToolContext, args: z.infer<S>) => Promise<ToolResult>;
}): Tool => ({ ...def, retries: def.retries ?? 0, run: (ctx, raw) => def.run(ctx, def.args.parse(raw)) });