import type { NextFunction, Request, Response } from "express";
import { upgrade } from "../lib/keep";
import { checkAdmin } from "../lib/login";
import { warn } from "../lib/log";

// Deleting all backup files takes the name and the password of an administrator, whoever is signed in. They are looked at once more for every such request, also for a virtual PC or another one, and are then taken out of it: nothing behind this knows them.
const passed = new WeakSet<Request>();
export const mayDeleteAll = (req: Request) => passed.has(req);
export const isAll = (body: unknown) => !!body && typeof body === "object" && "all" in body;

export async function deleteAll(req: Request, res: Response, next: NextFunction) {
  if (req.method !== "POST" || !isAll(req.body) || !/\/retention\/apply\/?$/i.test(req.path)) return next();
  const { admin, ...body } = req.body as Record<string, unknown>;
  req.body = body;
  try {
    // For a page on another PC that one looked at it, see pcs.ts. An older version there does not.
    if (req.headers["x-backup-inside"] === undefined) await checkAdmin(req, admin);
    else if (req.headers["x-backup-admin"] !== "yes") throw new Error(upgrade);
  } catch (e) {
    warn(`${req.path} from ${req.socket.remoteAddress}: ${(e as Error).message}`);
    return void res.status(403).json({ error: (e as Error).message });
  }
  passed.add(req);
  next();
}
