import type { Response } from "express";

// The browser saves what comes under this name.
export function asDownload(res: Response, name: string, size?: number) {
  res.set({
    "content-type": "application/octet-stream", "x-content-type-options": "nosniff",
    "content-disposition": `attachment; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
    ...(size !== undefined && { "content-length": String(size) }),
  });
}
