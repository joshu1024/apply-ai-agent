import express from "express";
import { upload } from "../controllers/cv.controller.js";
import { createRun, getRun, getRunEvents } from "../controllers/run.controller.js";
import { protect } from "../middleware/auth.middleware.js";
import { aiLimiter } from "../middleware/rateLimit.middleware.js";

const router = express.Router();
router.post("/", protect, aiLimiter, upload.single("cv"), createRun);
router.get("/:id", protect, getRun);
router.get("/:id/events", protect, getRunEvents);
export default router;