import { z } from "zod";
import { AppError, RunAbortedError } from "../utils/AppError.js";
import { RateGate } from "../utils/rateGate.js";


export type Usage = { promptTokens: number; completionTokens: number };
export type RawToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
export type ChatMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: RawToolCall[];
  tool_call_id?: string;
};
export type ToolSpec = { type: "function"; function: { name: string; description: string; parameters: object } };
export type ToolCall = { id: string; name: string; rawArgs: string };
export type AssistantTurn = { thought: string | null; toolCalls: ToolCall[]; usage: Usage; raw: ChatMessage };
export type LlmOpts = { signal?: AbortSignal; onUsage?: (u: Usage) => void };

type Body = { max_tokens: number } & Record<string, unknown>;
const ErrorBody = z.object({ error: z.object({ code: z.string().optional(), type: z.string().optional() }).optional() });
const safeJson = (s: string): unknown => { try { return JSON.parse(s); } catch { return null; } };
const GroqResponse = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({
          content: z.string().nullish(),
          tool_calls: z
            .array(z.object({
              id: z.string(),
              function: z.object({ name: z.string().optional(), arguments: z.string().optional() }).optional(),
            }))
            .nullish(),
        }),
        finish_reason: z.string().nullish(),
      }),
    )
    .default([]),
  usage: z.object({ prompt_tokens: z.number().optional(), completion_tokens: z.number().optional() }).optional(),
});
type GroqResponse = z.infer<typeof GroqResponse>;

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new RunAbortedError());
    const onAbort = () => { clearTimeout(timer); reject(new RunAbortedError()); };
    const timer = setTimeout(() => { signal?.removeEventListener("abort", onAbort); resolve(); }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
const usageOf = (d: GroqResponse, body: Body): Usage => ({
  promptTokens: d.usage?.prompt_tokens ?? Math.ceil(JSON.stringify(body.messages ?? "").length / 4),
  completionTokens: d.usage?.completion_tokens ?? body.max_tokens,
});

const gate = new RateGate(Number(process.env.GROQ_TPM) || 8000);
const REASONING = process.env.GROQ_REASONING_EFFORT; // optional: "low" | "medium" | "high"

const post = async (body: Body, opts: LlmOpts) => {
      const estimate = Math.ceil(JSON.stringify(body.messages ?? "").length / 4) + Math.min(body.max_tokens, 1500);
      let busy = false;

      for (let attempt = 0; attempt < 3; attempt++) {
        if (opts.signal?.aborted) throw new RunAbortedError();
        const wait = gate.waitMs(estimate);
        if (wait > 0) await sleep(wait, opts.signal);
        const slot = gate.reserve(estimate);
        const signal = AbortSignal.any([AbortSignal.timeout(45_000), ...(opts.signal ? [opts.signal] : [])]);

        const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model: process.env.GROQ_MODEL || "openai/gpt-oss-20b",
            temperature: 0,
            stream: false,
            ...(REASONING ? { reasoning_effort: REASONING } : {}),
            ...body,
          }),
          signal,
        }).catch(() => null);

        if (opts.signal?.aborted) { gate.release(slot); throw new RunAbortedError(); }

        if (res?.ok) {
          const parsed = GroqResponse.safeParse(await res.json().catch(() => null));
          if (parsed.success) {
            const usage = usageOf(parsed.data, body);
            slot.tokens = usage.promptTokens + usage.completionTokens; // replace the estimate with the real number
            opts.onUsage?.(usage);
            return { data: parsed.data, usage, finishReason: parsed.data.choices[0]?.finish_reason ?? null };
          }
          gate.release(slot);
          console.error("llm_unexpected_shape", parsed.error.issues.map((i) => i.path.join(".")));
          break;
        }

        gate.release(slot); // a rejected request spent nothing
        const errText = res ? await res.text().catch(() => "") : "";
        if (res) {
          const b = ErrorBody.safeParse(safeJson(errText));
          console.error("llm_http_error", {
            status: res.status,
            code: b.success ? b.data.error?.code : undefined,
            type: b.success ? b.data.error?.type : undefined,
            retryAfter: res.headers.get("retry-after"),
            limitTokens: res.headers.get("x-ratelimit-limit-tokens"),
            remainingTokens: res.headers.get("x-ratelimit-remaining-tokens"),
          });
        }
        if (res?.status === 429) busy = true;
        const retryable = !res || res.status === 429 || res.status >= 500 || errText.includes("tool_use_failed");
        if (!retryable || attempt === 2) break;
        const ra = Number(res?.headers.get("retry-after"));
        await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra, 30) * 1000 : 2 ** attempt * 1000, opts.signal);
      }
      throw busy
        ? new AppError(503, "The AI service is busy. Please wait a minute and try again.")
        : new AppError(502, "The AI service is unavailable right now. Please try again.");
};

export const chat = async (opts: { system: string; user: string; maxTokens?: number } & LlmOpts) => {
  const { data, usage, finishReason } = await post(
    { max_tokens: opts.maxTokens ?? 3000, messages: [{ role: "system", content: opts.system }, { role: "user", content: opts.user }] },
    opts,
  );
  return { text: data.choices[0]?.message.content ?? "", usage, finishReason };
};

export const chatWithTools = async (
  messages: ChatMessage[],
  tools: ToolSpec[],
  opts: LlmOpts & { maxTokens: number },
): Promise<AssistantTurn> => {
  const { data, usage } = await post({ max_tokens: opts.maxTokens, messages, tools, tool_choice: "auto" }, opts);
  const msg = data.choices[0]?.message;
  const calls = (msg?.tool_calls ?? []).map((c) => ({
    id: c.id,
    name: c.function?.name ?? "",
    rawArgs: c.function?.arguments ?? "{}",
  }));
  return {thought: msg?.content ?? null,
    toolCalls: calls,
    usage,
    raw: {
      role: "assistant",
      content: msg?.content ?? null,
      ...(calls.length
        ? { tool_calls: calls.map((c) => ({ id: c.id, type: "function" as const, function: { name: c.name, arguments: c.rawArgs } })) }
        : {}),
    },
  };
};