import { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";
import multer from "multer";
import { Prisma } from "@prisma/client";
import { AppError } from "../utils/AppError.js";

export const notFound: RequestHandler = (req, res) => {
  res.status(404).json({ error: "Route not found" });
};

export const errorHandler: ErrorRequestHandler = (err:unknown, req, res, next) => {
  let status = 500;
  let message = "Something went wrong";

  if (err instanceof AppError) {
    status = err.status;
    message = err.message;
  } else if (err instanceof ZodError) {
    status = 400;
    message = err.issues.map((i) => i.message).join("; ");
  } else if (err instanceof multer.MulterError) {
    status = 400;
    message = err.message;
  } else if (err instanceof Error && (err.name === "TokenExpiredError" || err?.name === "JsonWebTokenError")) {
    status = 401;
    message = "Not authorized";
  } else if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") { status = 409; message = "Already exists"; }
    else if (err.code === "P2025") { status = 404; message = "Not found"; }
  }

  if (status >= 500) console.error(`[${req.method} ${req.originalUrl}]`, err);

  if (res.headersSent) {
    const isSSE = String(res.getHeader("Content-Type")).includes("text/event-stream");
    if (isSSE && !res.writableEnded) {
      res.write(`data:${JSON.stringify({ error: message })}\n\n`);
      res.end();
      return;
    }
    return next(err);
  }

  res.status(status).json({ error: message });
};