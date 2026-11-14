import express from "express";
import { upload, parseCVController } from "../controllers/cv.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.post("/parse", protect, upload.single("cv"), parseCVController);

export default router;