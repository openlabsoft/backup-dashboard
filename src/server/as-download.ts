import type { Response } from "express";

// Both local files and relayed files finish on the browser-facing connection.
const transfers = new Map<string, "sending" | "done" | "failed">();
export const downloadState = (pass: string) => transfers.get(pass) ?? "waiting";

// The browser saves what comes under this name.
export function asDownload(res: Response, pass: string, name: string, size?: number) {
  transfers.set(pass, "sending");
  res.once("close", () => {
    transfers.set(pass, res.writableFinished ? "done" : "failed");
    setTimeout(() => transfers.delete(pass), 120_000).unref();
  });
  res.set({
    "content-type": "application/octet-stream", "x-content-type-options": "nosniff",
    "content-disposition": `attachment; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
    ...(size !== undefined && { "content-length": String(size) }),
  });
}
