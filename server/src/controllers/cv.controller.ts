import { Response } from "express";
import multer from "multer";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { AuthRequest } from "../types/index.js";
import { parseCV } from "../services/cv.service.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Multer config
const storage = multer.diskStorage({
  destination: path.join(__dirname, "../../../uploads/temp"),
  filename: (req, file, cb) => {
    const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, unique + path.extname(file.originalname));
  },
});

export const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
  fileFilter: (req, file, cb) => {
    const allowed = [
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "text/plain",
    ];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("Only PDF, DOCX, and TXT files are allowed."));
    }
  },
});

// POST /api/cv/parse
export const parseCVController = async (
  req: AuthRequest,
  res: Response
): Promise<void> => {
  const file = req.file;

  try {
    if (!file) {
      res.status(400).json({ error: "No file uploaded." });
      return;
    }

    const result = await parseCV(file.path, file.mimetype);

    // Clean up temp file
    if (fs.existsSync(file.path)) {
      fs.unlinkSync(file.path);
    }

    res.json({
      rawText: result.rawText,
      structured: result.structured,
    });
  } catch (error: any) {
    // Clean up temp file on error
    if (file && fs.existsSync(file.path)) {
      fs.unlinkSync(file.path);
    }

    console.error("parseCVController error:", error);
    res.status(500).json({ error: error.message || "Failed to parse CV." });
  }
};