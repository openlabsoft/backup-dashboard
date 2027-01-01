import { randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import { splitLists } from "../lib/list-parts";

const NEXT = "x-backup-next";
type Owner = { id: string; level: string };
type Rest = Owner & { parts: string[]; at: number; timer?: NodeJS.Timeout };
const pending = new Map<string, Rest>();

function keep(res: Response, rest: Rest) {
  const key = randomUUID();
  pending.set(key, rest);
  rest.timer = setTimeout(() => pending.delete(key), 60_000).unref();
  res.setHeader(NEXT, key);
}

// Called only after the login and permission checks. The continuation never
// repeats an operation and only the same member at the same level can read it.
export function listPages(req: Request, res: Response, { id, level }: Owner) {
  if (req.method === "GET" && req.path === "/api/list-page") {
    res.setHeader("cache-control", "no-store");
    const key = req.get(NEXT) ?? "", rest = pending.get(key);
    if (!id || !rest || rest.id !== id || rest.level !== level) res.status(404).json({ error: "다음 목록의 위치가 올바르지 않음" });
    else {
      clearTimeout(rest.timer);
      pending.delete(key);
      const text = rest.parts[rest.at];
      rest.parts[rest.at++] = "";
      if (rest.at < rest.parts.length) keep(res, rest);
      res.type("json").send(text);
    }
    return true;
  }
  // Inside this process pc-link splits the reply on the authenticated PC line.
  if (!id) return false;
  const json = res.json.bind(res);
  res.json = (value) => {
    if (!value || typeof value !== "object" || res.statusCode >= 400) return json(value);
    const { first, parts } = splitLists(value);
    if (parts.length) keep(res, { id, level, parts, at: 0 });
    return res.type("json").send(first);
  };
  return false;
}
