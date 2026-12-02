import { AppError, RunAbortedError } from "../utils/AppError.js";
import type { Tool, ToolContext } from "./types.js";

export type ToolOutcome =
  | { ok: true; summary: string; ms: number; attempts: number }
  | { ok: false; error: string; retryable: boolean; ms: number; attempts: number };

class ToolTimeoutError extends Error {}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
const isRetryable = (e: unknown) =>
  e instanceof ToolTimeoutError ||
  (e instanceof AppError ? [429, 502, 503].includes(e.status) : /ECONNRESET|ETIMEDOUT|fetch failed/i.test(messageOf(e)));

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(new RunAbortedError());
    const onAbort = () => { clearTimeout(t); reject(new RunAbortedError()); };
    const t = setTimeout(() => { signal.removeEventListener("abort", onAbort); resolve(); }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });

const runAttempt = async (tool: Tool, ctx: ToolContext, args: unknown) => {
  const ctl = new AbortController();
  const abort = () => ctl.abort();
  ctx.signal.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, tool.timeoutMs);
  try {
    return await Promise.race([
      tool.run({ ...ctx, signal: ctl.signal }, args),
      new Promise<never>((_, reject) =>
        ctl.signal.addEventListener("abort", () => reject(ctx.signal.aborted ? new RunAbortedError() : new ToolTimeoutError("timeout")), { once: true }),
      ),
    ]);
  } finally {
    clearTimeout(timer);
    ctx.signal.removeEventListener("abort", abort);
  }
};

export const executeToolSafely = async (
  tool: Tool | undefined,
  name: string,
  rawArgs: string,
  ctx: ToolContext,
  opts: { backoffMs: number } = { backoffMs: 1000 },
): Promise<ToolOutcome> => {
  const started = Date.now();
  const fail = (error: string, retryable: boolean, attempts: number): ToolOutcome =>
    ({ ok: false, error, retryable, attempts, ms: Date.now() - started });

  if (!tool) return fail(`Unknown tool "${name}".`, false, 0);

  let args: unknown;
  try { args = rawArgs ? JSON.parse(rawArgs) : {}; } catch { return fail("Arguments were not valid JSON.", false, 0); }
  const parsed = tool.args.safeParse(args);
  if (!parsed.success) {
    return fail(`Invalid arguments: ${parsed.error.issues.map((i) => `${i.path.join(".") || "args"} ${i.message}`).join("; ")}`, false, 0);
  }

  for (let attempt = 0; attempt <= tool.retries; attempt++) {
    if (ctx.signal.aborted) throw new RunAbortedError();
    try {
      const r = await runAttempt(tool, ctx, parsed.data);
      return { ok: true, summary: r.summary, attempts: attempt + 1, ms: Date.now() - started };
    } catch (e) {
      if (e instanceof RunAbortedError) throw e;
      const retryable = isRetryable(e);
      if (retryable && attempt < tool.retries) { await sleep(opts.backoffMs * 2 ** attempt, ctx.signal); continue; }

      console.error("tool_failure", {
        runId: ctx.runId,
        tool: tool.name,
        status: e instanceof AppError ? e.status : undefined,
        error: e instanceof Error ? e.constructor.name : "unknown",
      });
      const msg = e instanceof AppError ? e.message : e instanceof ToolTimeoutError ? "The tool timed out." : "The tool failed unexpectedly.";
      return fail(msg, retryable, attempt + 1);
    }
  }
  return fail("The tool failed.", false, tool.retries + 1);
};