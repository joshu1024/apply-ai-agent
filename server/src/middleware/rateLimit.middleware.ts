// src/middleware/rateLimit.middleware.ts
import rateLimit from "express-rate-limit";
export const aiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  message: { error: "Too many requests. Please wait and try again." },
});