import { Response } from "express";
import multer from "multer";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { AuthRequest } from "../types/index.js";
import { parseCV } from "../services/cv.service.js";
import { detectCvFormat } from "../utils/fileType.js";
import { AppError } from "../utils/AppError.js";
import { cleanup } from "../utils/cleanup.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const storage = multer.diskStorage({
  destination: path.join(__dirname, "../../../uploads/temp"),
  filename: (req, file, cb) => {
    const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, unique + path.extname(file.originalname));
  },
});

export const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 ,files: 1},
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

export const parseCVController = async (
  req: AuthRequest,
  res: Response
): Promise<void> => {
  const file = req.file;
 if (!file) throw new AppError(400, "No file uploaded.");
  try {
    const format = await detectCvFormat(file.path, file.originalname, file.mimetype);

    if (fs.existsSync(file.path)) {
      fs.unlinkSync(file.path);
    }

    res.json(await parseCV(file.path, format));
  } finally {
    await cleanup(file.path);
  }
};