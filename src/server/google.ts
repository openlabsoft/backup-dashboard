import type { NextFunction, Request, Response } from "express";
import { finishLogin } from "../lib/google";
import { handed } from "../lib/pcs";

// Google's sign-in comes back to http://127.0.0.1:port without a path.
export async function googleReturn(req: Request, res: Response, next: NextFunction) {
  const url = new URL(req.originalUrl, "http://127.0.0.1");
  if (req.method !== "GET" || url.pathname !== "/" || !url.searchParams.has("state")) return next();
  return answerPage(res, "구글 드라이브 API 연결 완료", async () => { if (!(await handed(url.searchParams))) await finishLogin(url.searchParams); });
}

// The small page at the end of a sign-in elsewhere: what `work` did, or why it did not.
export async function answerPage(res: Response, done: string, work: () => Promise<void>) {
  let title = done;
  let text = "이 창은 닫아도 됨";
  try {
    await work();
  } catch (e) {
    title = "연결 실패";
    text = (e as Error).message;
  }
  const safe = text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  res.set({ "cache-control": "no-store", "referrer-policy": "no-referrer" }).type("html").send(
    `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light dark"><title>${title}</title><body style="font-family:sans-serif;max-width:32rem;margin:15vh auto;padding:0 20px;line-height:1.6"><h1 style="font-size:1.4rem">${title}</h1><p>${safe}</p></body></html>`,
  );
}
