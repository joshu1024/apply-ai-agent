import { rm } from "node:fs/promises";

export const cleanup = (filePath: string) =>
  rm(filePath, { force: true }).catch((e: unknown) =>
    console.error("upload_cleanup_failed", { error: e instanceof Error ? e.name : "unknown" }),
  );