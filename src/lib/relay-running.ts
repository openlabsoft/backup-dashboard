import { selfOn } from "./phone-way";
import { runningNow } from "./relay-pcs";
import { relayOf, type Relay } from "./relay";
import { warn } from "./log";
import { pushTo } from "./notify-phone";
import type { Data } from "./store";
import type { Phone } from "./types";

// What the phones show among their notices: the backups that run now, for those that asked for it, and how one ended that was asked for from a notice. It goes by Firebase Cloud Messaging only and is never written to Firestore.
const S = 1000, MOST = 8;
const LONG = 20 * S; // shorter ones are not told at all
const GAP = 5 * S, AGAIN = 60 * S; // between two messages: when one begins or ends, and when only the numbers are others
const STILL = 4 * 60 * S; // also when nothing is new: the app takes the notice away after six minutes without a word
const FAULT = 30 * S;

export type Going = { pc: string; pcName: string; card: string; name: string; state: "running" | "waiting"; percent?: number };
type Said = { at: number; who: string; what: string; wait?: number; busy?: boolean };

const cut = (s: string, most: number) => { const all = Buffer.from(s); return all.length > most ? `${all.subarray(0, most - 3).toString().replace(/\uFFFD+$/, "")}…` : s; };
const seen = new Map<string, number>(); // since when each of them is there
const said = new Map<string, Said>(); // by the phone
let timer: NodeJS.Timeout | undefined;

// What is to be told now, and whether it is urgent. Undefined: nothing yet.
export function nextWord(last: Omit<Said, "busy"> | undefined, all: Going[], now: number): { who: string; what: string; list: Going[]; more: number; high: boolean } | undefined {
  const list = all.slice(0, MOST), who = all.map((one) => `${one.pc} ${one.card}`).sort().join("\n"), what = JSON.stringify([list, all.length]);
  if (!who && !last?.who) return;
  const since = last ? now - last.at : Infinity, other = who !== (last?.who ?? "");
  if (last && since >= 0 && (now < (last.wait ?? 0) || since < (other ? GAP : what !== last.what ? AGAIN : STILL))) return;
  return { who, what, list, more: all.length - list.length, high: other };
}

// Those that are there for long enough, the ones that run first. One that waits is only told beside one that runs.
export function lasting(all: Going[], now: number): Going[] {
  const keys = new Set(all.map((one) => `${one.pc} ${one.card}`));
  for (const [key, at] of seen) if (!keys.has(key) || at > now) seen.delete(key);
  for (const key of keys) if (!seen.has(key)) seen.set(key, now);
  const long = all.filter((one) => now - seen.get(`${one.pc} ${one.card}`)! >= LONG), running = long.filter((one) => one.state === "running");
  return running.length ? [...running, ...long.filter((one) => one.state === "waiting")] : [];
}

// Called whenever something changed, and by itself as long as there is something to tell.
export function tellRunning(d: Data | undefined, now = Date.now()) {
  const way = d?.notify?.phone, phones = way?.show ? way.list.filter((p) => p.relay && p.running && !p.mute && (!p.ip || selfOn(way))) : [];
  for (const id of said.keys()) if (!phones.some((p) => p.id === id)) said.delete(id);
  clearTimeout(timer);
  timer = undefined;
  if (!d || !way || !phones.length) return void seen.clear();
  let all: Going[];
  try { all = runningNow(d); } catch { return; }
  const list = lasting(all, now), root = relayOf(d).pc;
  for (const phone of phones) {
    const last = said.get(phone.id);
    if (last?.busy) continue;
    const word = nextWord(last, list, now);
    if (!word) continue;
    const mine: Said = { at: now, who: word.who, what: word.what, busy: true };
    said.set(phone.id, mine);
    const rows = word.list.map((one) => ({ ...one, name: cut(one.name, 100), pcName: cut(one.pcName, 60) }));
    void pushTo(way.key, phone, { kind: "running", root, at: new Date(now).toISOString(), list: JSON.stringify(rows), ...(word.more > 0 && { more: String(word.more) }) }, { priority: word.high ? "HIGH" : "NORMAL", collapse_key: "running", ttl: "120s" })
      .then(() => { mine.busy = false; }, (e: Error) => {
        warn("running backups not told to a phone:", e.message);
        // As if it had not been said, but not at once again.
        if (said.get(phone.id) === mine) said.set(phone.id, { at: last?.at ?? 0, who: last?.who ?? "", what: last?.what ?? "", wait: now + FAULT });
      });
  }
  if (all.length || [...said.values()].some((one) => one.who || one.busy)) timer = setTimeout(() => tellRunning(source?.()), GAP).unref();
}
let source: (() => Data | undefined) | undefined;
export const runningFrom = (from: () => Data | undefined) => { source = from; };

// How a backup stands that was started from a notice, to the phone that did it and in the order in which it came about.
let line = Promise.resolve();
export function tellRan(key: Parameters<typeof pushTo>[0], phone: Phone, { id, state, why }: Pick<Relay["used"][number], "id" | "state" | "why">) {
  const data = { kind: "ran", id, state, ...(why && { why }) };
  const go = () => pushTo(key, phone, data, { priority: "HIGH" });
  line = line.then(() => go().catch(async () => { await new Promise((done) => setTimeout(done, GAP)); await go(); })).then(() => {}, (e: Error) => warn("the end of a backup not told to a phone:", e.message));
  return line;
}
