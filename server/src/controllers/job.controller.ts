// src/controllers/job.controller.ts
import { Response } from "express";
import { z } from "zod";
import { AuthRequest } from "../types/index.js";
import { fetchJobPage } from "../services/fetchJob.service.js";
import { parseJob } from "../services/job.service.js";
const Body = z
  .object({
    jobText: z.string().trim().min(50,"Job text must be at least 50 characters").max(20000,"Job text is too long").optional(),
    jobUrl: z.string().trim().url().max(2000).optional(),
  })
  .refine((b) => Boolean(b.jobText) !== Boolean(b.jobUrl), { message: "Provide either jobText or jobUrl" });

export const parseJobController = async (req: AuthRequest, res: Response) => {
    
  const { jobText, jobUrl } = Body.parse(req.body);
  const source = jobUrl ? await fetchJobPage(jobUrl) : { text: jobText!, finalUrl: null };
  const { job, flagged } = await parseJob(source.text);
  res.json({
    structured: job,
    source: { type: jobUrl ? "url" : "text", url: source.finalUrl, flaggedInjectionPhrases: flagged },
  });
};