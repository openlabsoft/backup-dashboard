import type { Page } from "@/lib/pages";
import { OURS } from "@/lib/virtual-id";
import { ask } from "./ask";
import { at } from "./me";

// Lists come in pages. A PC with an older version has no such addresses: from it everything is read at once as before, and the pages are made here.
const AGAIN = 60_000; // ms until such a PC is asked anew: it can have been updated
const older = new Map<string, number>();

export async function paged<T>(pc: string, url: string, old: () => Promise<T>): Promise<T> {
  const key = pc + " " + url.split("?")[0].replace(/^\/api\/jobs\/[^/]+\/(log|copies)\//, "/api/jobs/:id/$1/");
  if ((older.get(key) ?? 0) > Date.now()) return old();
  try { return await ask<T>(at(pc, url)); } catch (e) {
    if (!/^Cannot (GET|POST) /.test((e as Error).message)) throw e;
    older.set(key, Date.now() + AGAIN);
    return old();
  }
}

export const query = (all: Record<string, string | number | undefined>) => { const q = new URLSearchParams(Object.entries(all).flatMap(([key, value]) => (value === undefined || value === "" ? [] : [[key, String(value)]]))).toString(); return q && `?${q}`; };

// A visible page can contain one row from each of many virtual PCs on the same server.
type Slice = { pc: string; start: number; take: number };
export async function virtualRows<T>(kind: "logs" | "drills", slices: Slice[], filter: Record<string, string | undefined>) {
  const parts = slices.filter((s) => s.take && s.pc.startsWith(OURS));
  if (parts.length < 2) return new Map<string, T[]>();
  const rows = await ask<T[][]>("/api/settings/virtual/rows" + query({ ...filter, kind }), "POST", { parts });
  return new Map(parts.map((part, i) => [part.pc, rows[i]]));
}

// Goes through all pages, one after the other. The same is never taken twice.
export async function everyPage<T>(read: (after?: string) => Promise<Page<T>>, idOf: (one: T) => string): Promise<T[]> {
  const all = new Map<string, T>();
  for (let after: string | undefined; ;) {
    const { items, next } = await read(after);
    for (const one of items) all.set(idOf(one), one);
    if (!next || next === after) return [...all.values()];
    after = next;
  }
}
