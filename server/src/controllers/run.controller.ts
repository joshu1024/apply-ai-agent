import { Response } from "express";
import { z } from "zod";
import prisma from "../config/prisma.js";
import { AuthRequest } from "../types/index.js";
import { AppError } from "../utils/AppError.js";
import { detectCvFormat } from "../utils/fileType.js";
import { extractRawText } from "../services/cv.service.js";
import { runAgent } from "../agent/agent.service.js";
import { AGENT } from "../config/agent.config.js";
import { runSelect, eventSelect } from "./run.select.js";
import { cleanup } from "../utils/cleanup.js";

const requireUser = (req: AuthRequest) => {
  if (!req.user) throw new AppError(401, "Not authorized");
  return req.user;
};

const Body = z
  .object({
    jobText: z.string().trim().min(50, "Job text must be at least 50 characters").max(20000).optional(),
    jobUrl: z.string().trim().url("Enter a valid URL").max(2000).optional(),
    costCapUsd: z.coerce.number().min(0.001, "costCapUsd must be at least 0.001").max(0.5, "costCapUsd must be at most 0.5").optional(),
  })
  .refine((b) => Boolean(b.jobText) !== Boolean(b.jobUrl), { message: "Provide either jobText or jobUrl" });

const IdParams = z.object({ id: z.string().uuid("Invalid run id") });
const EventsQuery = z.object({
  after: z.coerce.number().int().min(-1).default(-1),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

// 201 means the run was created and executed. The outcome is in `status`: done, stopped or failed.
// The client must branch on `status`. On Day 12 this becomes 202 plus polling.
export const createRun = async (req: AuthRequest, res: Response) => {
  const user = requireUser(req);
  const file = req.file;
  if (!file) throw new AppError(400, "No CV file uploaded.");
  try {
    const input = Body.parse(req.body);
    const format = await detectCvFormat(file.path, file.originalname, file.mimetype);
    const cvText = await extractRawText(file.path, format);
    if (cvText.trim().length < 100) {
      throw new AppError(422, "We couldn't find enough text in that file. Upload a text-based PDF or a DOCX.");
    }
    const created = await prisma.agentRun.create({
      data: {
        userId: user.id,
        cvText,
        jobText: input.jobText ?? null,
        jobUrl: input.jobUrl ?? null,
        costCapUsd: input.costCapUsd ?? AGENT.defaultCostCapUsd,
      },
      select: { id: true },
    });
    await runAgent(created.id);
    const run = await prisma.agentRun.findUniqueOrThrow({ where: { id: created.id }, select: runSelect });
    res.status(201).json(run);
  } finally {
    await cleanup(file.path);
  }
};

export const getRun = async (req: AuthRequest, res: Response) => {
  const user = requireUser(req);
  const { id } = IdParams.parse(req.params);
  const run = await prisma.agentRun.findFirst({ where: { id, userId: user.id }, select: runSelect });
  if (!run) throw new AppError(404, "Run not found");
  res.json(run);
};
export const getRunEvents = async (req: AuthRequest, res: Response) => {
  const user = requireUser(req);
  const { id } = IdParams.parse(req.params);
  const { after, limit } = EventsQuery.parse(req.query);
  const owned = await prisma.agentRun.findFirst({ where: { id, userId: user.id }, select: { id: true } });
  if (!owned) throw new AppError(404, "Run not found");
  const events = await prisma.traceEvent.findMany({
    where: { runId: id, seq: { gt: after } },
    orderBy: { seq: "asc" },
    take: limit,
    select: eventSelect,
  });
  res.json({ events, nextAfter: events.length ? events[events.length - 1].seq : after });
};