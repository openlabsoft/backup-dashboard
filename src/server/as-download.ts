import type { Response } from "express";
import { shared } from "../lib/store";
import { follow } from "../lib/operations";

// Both local files and relayed files finish on the browser-facing connection.
const transfers = new Map<string, { state: "sending" | "done" | "failed"; share?: () => number | undefined; stop?: () => void }>();
export const downloadState = (pass: string) => { const one = transfers.get(pass); return { state: one?.state ?? "waiting", share: one?.share?.() }; };
export const breakOff = (pass: string) => transfers.get(pass)?.stop?.();

// Where the file lies, until it is fetched.
const titles = new Map<string, string>();
export function liesAt(pass: string, title: string | undefined) {
  if (!title) return;
  titles.set(pass, title);
  setTimeout(() => titles.delete(pass), 10 * 60 * 1000).unref();
}

// It is saved under this name.
export function nameIt(res: Response, name: string, size?: number) {
  res.set({
    "content-type": "application/octet-stream", "x-content-type-options": "nosniff",
    "content-disposition": `attachment; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
    ...(size !== undefined && { "content-length": String(size) }),
  });
}

// For the browser, which the page and the phone follow meanwhile.
export function asDownload(res: Response, pass: string, name: string, size?: number, pc = "", from = titles.get(pass)) {
  titles.delete(pass);
  const { socket } = res, before = socket?.bytesWritten ?? 0;
  let ended: { good: boolean; text: string; at: string } | undefined;
  const share = () => (ended?.good ? 1 : size && socket ? (socket.bytesWritten - before) / size : undefined);
  transfers.set(pass, { state: "sending", share, stop: () => res.destroy() });
  follow({ pc, act: "download", name, from }, () => ({ count: 1, share: share(), ended }));
  res.once("close", () => {
    transfers.set(pass, { state: res.writableFinished ? "done" : "failed" });
    ended = { good: res.writableFinished, text: "", at: new Date().toISOString() };
    shared.changed?.();
    setTimeout(() => transfers.delete(pass), 120_000).unref();
  });
  nameIt(res, name, size);
}
