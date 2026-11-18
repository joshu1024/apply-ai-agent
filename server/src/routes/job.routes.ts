// src/routes/job.routes.ts
import express from "express";
import { parseJobController } from "../controllers/job.controller.js";
import { protect } from "../middleware/auth.middleware.js";
import { aiLimiter } from "../middleware/rateLimit.middleware.js";

const router = express.Router();
router.post("/parse", protect, aiLimiter, parseJobController);
export default router;