import { FIXED as F } from "./fixed";
import { seal, type Cloud } from "./relay-cloud";
import type { Phone } from "./types";

// A small sign of life for each phone. What the phone shows is only written when something changes, so nothing new there does not mean that the dashboard is off.
// It lies among the answers, where the phone may already read what is its own. An app that does not know of it leaves it alone.
const ALIVE = "alive-";
export const isAlive = (id: string) => id.startsWith(ALIVE);

const since = new Date(Date.now() - process.uptime() * 1000).toISOString();
const told = new Map<string, number>();
let left = false;

// The few numbers that the phone shows on its home screen. They come along, so that it never has to ask for them. A PC that is not connected is left out, as in the app.
type Shown = { connected: boolean; cards: { state: string; success?: string | null }[] };
export function sumOf(pcs: Shown[]) {
  const cards = pcs.filter((pc) => pc.connected).flatMap((pc) => pc.cards), count = (state: string) => cards.filter((card) => card.state === state).length;
  return { ok: count("ok"), failed: count("failed"), last: cards.reduce((last, { success }) => success && success > last ? success : last, "") };
}

// Tells those whose turn it is, and gives the time of the next turn.
export async function sayAlive(c: Pick<Cloud, "answers" | "time">, phones: Phone[], sum?: ReturnType<typeof sumOf>, off = false) {
  if (off) left = true; // nothing after the farewell
  const mine = phones.filter((p) => p.relay);
  for (const uid of told.keys()) if (!mine.some((p) => p.relay!.uid === uid)) told.delete(uid);
  let next = Infinity;
  for (const { relay } of mine) {
    if (left && !off) return Infinity;
    const { uid, key } = relay!, now = Date.now(), last = told.get(uid);
    // last > now: the clock was put back.
    if (off || last === undefined || last > now || now - last >= F.relayAlive) {
      const ref = c.answers.doc(ALIVE + uid);
      await ref.set({ uid, at: c.time(), box: seal(key, ref.path, { v: 1, state: off ? "off" : "on", since, sum }) });
      told.set(uid, now);
    }
    next = Math.min(next, told.get(uid)! + F.relayAlive);
  }
  return next;
}
export const forgetAlive = () => told.clear();