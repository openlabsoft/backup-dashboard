import { to } from "./me";
import { did } from "./news";
import { answer as drawn } from "./pretend";

// Nothing came back: the program is off, starts again, or the network is gone for a moment.
export class Unreachable extends Error {}

// Asks the program for something. What went wrong comes back in words for the person, never in those of the browser.
export async function ask<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const own = drawn(to(url, body), method, body);
  if (own && "error" in own) throw new Error(own.error);
  if (own) { did(url, method, own.answer); return own.answer as T; }
  const r = await fetch(to(url, body), method === "GET" ? undefined : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) }).catch(() => null);
  if (!r) throw new Unreachable("프로그램에 연결할 수 없음");
  const answer = await r.json().catch(() => null);
  if (!r.ok) throw new Error(answer?.error ?? "처리 실패");
  did(url, method, answer);
  return answer as T;
}
