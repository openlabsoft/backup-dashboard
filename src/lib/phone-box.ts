import { randomUUID } from "node:crypto";
import { stir } from "./relay-local";
import { type Data, update } from "./store";
import type { Phone } from "./types";

// Notices for the phones of the IP way. Nobody brings them there: they lie here until the app fetches them, which it does every 15 minutes when it is closed.
export type Kept = { id: string; uid: string; at: string; data: Record<string, string> };
const MOST = 50, LONG = 7 * 24 * 60 * 60 * 1000; // for each phone
const passing = new Map<string, Kept>(); // the backups that run now: only the last word counts, and it is soon of no use
const SOON = 120_000;

export async function keepNotice(phone: Phone, data: Record<string, string>) {
  const uid = phone.relay?.uid;
  if (!uid) return;
  const one: Kept = { id: randomUUID(), uid, at: new Date().toISOString(), data };
  if (data.kind === "running") passing.set(uid, one);
  else await update((d) => {
    if (!d.relay || !d.notify?.phone?.list.some((p) => p.relay?.uid === uid)) return;
    const now = Date.now(), all = [...(d.relay.kept ?? []).filter((k) => now - Date.parse(k.at) < LONG), one], mine = all.filter((k) => k.uid === uid);
    const old = new Set(mine.slice(0, Math.max(0, mine.length - MOST)));
    d.relay.kept = all.filter((k) => !old.has(k));
  });
  stir(uid);
}

export const noticesOf = (d: Data | undefined, uid: string) => {
  const now = passing.get(uid);
  return [...(d?.relay?.kept ?? []).filter((k) => k.uid === uid), ...now && Date.now() - Date.parse(now.at) < SOON ? [now] : []].map(({ id, at, data }) => ({ id, at, data }));
};

// The phone has these.
export async function gotNotices(d: Data | undefined, uid: string, ids: unknown) {
  if (!Array.isArray(ids) || !ids.length) return;
  if (ids.includes(passing.get(uid)?.id)) passing.delete(uid);
  const mine = (k: Kept) => k.uid === uid && ids.includes(k.id);
  if (d?.relay?.kept?.some(mine)) await update((data) => { if (data.relay?.kept) data.relay.kept = data.relay.kept.filter((k) => !mine(k)); });
}