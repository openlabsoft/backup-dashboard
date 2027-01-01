import { collectLists } from "@/lib/list-parts";
import { at, to } from "./me";
import { did } from "./news";

// Nothing came back: the program is off, starts again, or the network is gone for a moment.
export class Unreachable extends Error {}

// Only so many questions are on their way at the same time: with a thousand PCs a browser refuses to take any more. The others wait for their turn.
const MOST = 200;
let going = 0;
const turns: (() => void)[] = [];
async function send(url: string, how?: RequestInit) {
  if (going >= MOST) await new Promise<void>((begin) => turns.push(begin)); else going++;
  try { return await fetch(url, how); } catch { return null; } finally { const next = turns.shift(); if (next) next(); else going--; }
}

// Asks the program for something. What went wrong comes back in words for the person, never in those of the browser.
export async function ask<T>(url: string, method = "GET", body?: unknown, pc?: string): Promise<T> {
  const target = pc === undefined ? to(url, body) : at(pc, url);
  const r = await send(target, method === "GET" ? undefined : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
  if (!r) throw new Unreachable("프로그램에 연결할 수 없음");
  const answer = await r.json().catch(() => null);
  if (!r.ok) throw new Error(answer?.error ?? "처리 실패");
  let key = r.headers.get("x-backup-next");
  if (key) {
    const append = collectLists(answer);
    while (key) {
      const more = await send("/api/list-page", { headers: { "x-backup-next": key }, cache: "no-store" });
      if (!more) throw new Unreachable("프로그램에 연결할 수 없음");
      const page = await more.json();
      if (!more.ok) throw new Error(page?.error ?? "처리 실패");
      append(page);
      key = more.headers.get("x-backup-next");
    }
  }
  did(url, method, answer);
  return answer as T;
}
