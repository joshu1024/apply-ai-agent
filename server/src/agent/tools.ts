import { z } from "zod";
import { AppError } from "../utils/AppError.js";
import { sanitizeUntrusted } from "../utils/sanitize.js";
import { extractCVStructure } from "../services/cv.service.js";
import { parseJob } from "../services/job.service.js";
import { fetchJobPage } from "../services/fetchJob.service.js";
import { defineTool, type Tool } from "./types.js";

const NoArgs = z.object({}).strict();
const noParams = { type: "object", properties: {}, additionalProperties: false };
const clean = (s: string) => sanitizeUntrusted(s).text;

export const tools: Tool[] = [
  defineTool({
    name: "parseCV",
    description: "Extract structured data (skills, experience, education, seniority) from the user's uploaded CV. Takes no arguments.",
    parameters: noParams,
    args: NoArgs,
    timeoutMs: 180_000,
    run: async (ctx) => {
      const cv = await extractCVStructure(ctx.cvText, { signal: ctx.signal, onUsage: ctx.addUsage });
      ctx.signal.throwIfAborted(); // a timed-out tool must not change state
      ctx.state.cv = cv;
      return { summary: `CV parsed: ${cv.skills.length} skills, ${cv.experience.length} roles, seniority ${cv.seniorityLevel}, about ${cv.yearsOfExperience} years. Skills: ${cv.skills.slice(0, 25).map(clean).join(", ")}.` };
    },
  }),
  defineTool({
    name: "fetchJob",
    description: "Download the job page from the URL the user provided. Takes no arguments. Only works when a job URL was provided.",
    parameters: noParams,
    args: NoArgs,
    timeoutMs: 30_000,
    retries: 1, // read-only GET
    run: async (ctx) => {
      if (!ctx.jobUrl) throw new AppError(400, "No job URL was provided for this run. Use parseJob on the pasted text.");
      const page = await fetchJobPage(ctx.jobUrl, ctx.signal);
      ctx.signal.throwIfAborted();
      ctx.state.jobPageText = page.text;
      return { summary: `Fetched the job page (${page.text.length} characters). Call parseJob next.` };
    },
  }),
  defineTool({
    name: "parseJob",
    description: "Extract structured requirements from the job posting (fetched page or pasted text). Takes no arguments.",
    parameters: noParams,
    args: NoArgs,
    timeoutMs: 180_000,
    run: async (ctx) => {
      const text = ctx.state.jobPageText ?? ctx.jobText;
      if (!text) throw new AppError(400, "No job text yet. If a job URL was provided, call fetchJob first.");
      const { job } = await parseJob(text, { signal: ctx.signal, onUsage: ctx.addUsage });
      ctx.signal.throwIfAborted();
      ctx.state.job = job;
      const req = job.requirements;
      return { summary: `Job parsed: "${clean(job.title)}" at ${clean(job.company ?? "unknown company")}, seniority ${job.seniorityLevel}. ${req.filter((r) => r.importance === "required").length} required and ${req.filter((r) => r.importance === "preferred").length} preferred requirements: ${req.map((r) => clean(r.skill)).join(", ")}.` };
    },
  }),
  defineTool({
    name: "finish",
    description: "End the run with a one-sentence summary. Allowed only after both the CV and the job have been parsed.",
    parameters: {
      type: "object",
      properties: { summary: { type: "string", description: "One sentence on what was prepared." } },
      required: ["summary"],
      additionalProperties: false,
    },
    args: z.object({ summary: z.string().min(1).max(500) }).strict(),
    timeoutMs: 5_000,
    run: async (ctx, args) => {
      const missing = [!ctx.state.cv && "the CV", !ctx.state.job && "the job"].filter(Boolean);
      if (missing.length) throw new AppError(409, `Cannot finish yet. Still missing: ${missing.join(" and ")}.`);
      return { summary: clean(args.summary).slice(0, 300) }; // model output is untrusted
    },
  }),
];