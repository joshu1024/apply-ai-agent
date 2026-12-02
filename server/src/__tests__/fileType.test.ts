import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { detectCvFormat } from "../utils/fileType.js";

const tmp = (name: string, data: Buffer | string) => {
  const p = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "cv-")), name);
  fs.writeFileSync(p, data);
  return p;
};

describe("detectCvFormat", () => {
  it("accepts plain text", async () => {
    expect(await detectCvFormat(tmp("a.txt", "hello world"), "a.txt", "text/plain")).toBe("txt");
  });
  it("rejects binary data named .txt", async () => {
    await expect(detectCvFormat(tmp("a.txt", Buffer.from([0, 1, 2, 3])), "a.txt", "text/plain")).rejects.toMatchObject({ status: 415 });
  });
  it("rejects a PDF renamed to .txt", async () => {
    const pdf = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n");
    await expect(detectCvFormat(tmp("a.txt", pdf), "a.txt", "text/plain")).rejects.toMatchObject({ status: 400 });
  });
  it("rejects an empty file", async () => {
    await expect(detectCvFormat(tmp("a.txt", ""), "a.txt", "text/plain")).rejects.toMatchObject({ status: 400 });
  });
});