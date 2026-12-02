import fs from "node:fs";
import path from "node:path";
import { fileTypeFromFile } from "file-type";
import { AppError } from "./AppError.js";

export type CvFormat = "pdf" | "docx" | "txt";
const MAX_BYTES = 10 * 1024 * 1024;
const BY_MIME: Record<string, CvFormat> = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
};
const EXT: Record<CvFormat, string> = { pdf: ".pdf", docx: ".docx", txt: ".txt" };

export const detectCvFormat = async (filePath: string, originalName: string, declaredMime: string): Promise<CvFormat> => {
  const size = fs.statSync(filePath).size;
  if (size === 0 || size > MAX_BYTES) throw new AppError(400, "The file is empty or larger than 10 MB.");

  let format: CvFormat;
  const detected = await fileTypeFromFile(filePath);
  if (detected) {
    const f = BY_MIME[detected.mime];
    if (!f) throw new AppError(415, "Unsupported file type. Upload a PDF, DOCX or TXT.");
    format = f;
  } else {
    const buf = fs.readFileSync(filePath);
    if (buf.includes(0)) throw new AppError(415, "Unsupported file type. Upload a PDF, DOCX or TXT.");
    try { new TextDecoder("utf-8", { fatal: true }).decode(buf); }
    catch { throw new AppError(415, "The file is not valid UTF-8 text."); }
    format = "txt";
  }

  if (path.extname(originalName).toLowerCase() !== EXT[format]) {
    throw new AppError(400, "The file extension does not match its content.");
  }
  const mimeOk = format === "txt" ? declaredMime === "text/plain" : BY_MIME[declaredMime] === format;
  if (!mimeOk) throw new AppError(400, "The declared file type does not match its content.");
  return format;
};