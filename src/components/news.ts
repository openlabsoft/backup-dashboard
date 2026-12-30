import { useEffect, useMemo, useSyncExternalStore } from "react";
import { tr } from "@/i18n";
import { placesOf } from "@/lib/places";
import { cloudName, fileOf } from "@/lib/steps";
import type { Act, JobView, PcView } from "@/lib/types";
import { bytes } from "./format";
import { me } from "./me";

// Which tabs have something new to look at, told only from what the page gets anyway. What was seen is kept in this browser.
const SEEN = "backup-seen";
const AWAY = 60_000; // ms a PC has to be away before that is told: after an update all of them are for a moment
const LOOK = 15_000; // ms
const VIRTUAL = "virtual-"; // of developer mode: see pretend-state.ts. Never kept

// A sign of one thing on one tab. An event is new when its value is another one than the one that was seen; a state, when it got worse since.
type Sign = { tab: string; key: string; pc: string; value: string; state?: true; press?: string; end?: number; mine?: boolean }; // press, end: what somebody has to press for it, and when it was over
type Seen = { pcs: string[]; tabs: Record<string, Record<string, string>> }; // pcs: those of which was once taken as seen all there was
let seen: Seen | undefined;
const since = new Map<string, { online: boolean; at: number }>(); // how long each PC has been there or away, as far as this page knows
const pressed = new Map<string, number>(); // what was started or added in this page, and when
const listeners = new Set<() => void>();
let tabs = ""; // the ones with something new
type Input = { list: PcView[]; jobs: JobView[] | null; acts: Act[]; view: string };
let input: Input | undefined;

const read = (): Seen => { try { return { pcs: [], tabs: {}, ...JSON.parse(localStorage.getItem(SEEN) ?? "{}") as Partial<Seen> }; } catch { return { pcs: [], tabs: {} }; } };
function keep(all: Seen) {
  const real = (one: string) => !one.includes(VIRTUAL);
  const text = JSON.stringify({ pcs: all.pcs.filter(real), tabs: Object.fromEntries(Object.entries(all.tabs).map(([tab, its]) => [tab, Object.fromEntries(Object.entries(its).filter(([key]) => real(key)))])) });
  try { if (localStorage.getItem(SEEN) !== text) localStorage.setItem(SEEN, text); } catch { /* until the page closes */ }
}

// Called for everything that is asked of the program: what somebody does here is no news to them.
export function did(url: string, method: string, answer: unknown) {
  if (method !== "POST") return;
  const [, what, id, how] = /\/api\/(jobs|drills)(?:\/([\w-]+)\/(run|now))?$/.exec(url) ?? [];
  if (id) pressed.set(`${how} ${id}`, Date.now());
  else if (what === "jobs" && typeof (answer as { id?: unknown } | null)?.id === "string") pressed.set(`add ${(answer as { id: string }).id}`, Date.now());
}

const isBusy = ({ status }: JobView) => status === "running" || status === "queued";
const dayOf = (at: number | string) => new Date(at).toDateString();

function signsOf({ list, jobs, acts }: Input, now: number): Sign[] {
  const all: Sign[] = [];
  const byMe = (job: string, text: string, end: number, after = 0) => acts.some((a) => a.job === job && a.text === text && a.by === me.name && Date.parse(a.at) <= end && Date.parse(a.at) > after);
  const on = Map.groupBy(jobs!, (job) => job.pc ?? "");
  for (const { id: pc } of list) {
    const { online, at } = since.get(pc)!;
    if (online || now - at >= AWAY) all.push({ tab: "board", key: `away ${pc}`, pc, value: online ? "0" : "1", state: true });
    if (!online) continue; // how things stand there is not known
    const own = on.get(pc) ?? [], yesterday = dayOf(new Date(now).setHours(-12));
    let report = false;
    for (const job of own) {
      const runs = job.log.filter((e) => !e.cancelled), [last, before] = runs, end = last ? Date.parse(last.at) + last.durationMs : 0;
      all.push({ tab: "all", key: job.id, pc, value: "1", mine: pressed.has(`add ${job.id}`) || acts.some((a) => a.job === job.id && a.text === "새로 추가" && a.by === me.name) });
      // One that fails again and again for the same reason is told once a day, not each time it is tried again.
      if (last && !last.ok && !isBusy(job)) all.push({ tab: "board", key: `failed ${job.id}`, pc, value: `${job.lastSuccess ?? ""} ${dayOf(last.at)} ${last.message.replace(/\d+/g, "").slice(0, 60)}`, press: `run ${job.id}`, end });
      if (!isBusy(job) && !job.draft) all.push({ tab: "board", key: `space ${job.id}`, pc, value: job.status === "space" ? "1" : "0", state: true });
      const { drilled } = job;
      if (drilled) {
        const over = Date.parse(drilled.at) + drilled.durationMs, press = `now ${job.id}`;
        all.push({ tab: "drills", key: job.id, pc, value: drilled.at, press, end: over, mine: drilled.result === "ok" && ((pressed.get(press) ?? Infinity) < over || (drilled.regular !== undefined && byMe(job.id, "지금 훈련 누름", over, over - 86_400_000))) });
      }
      const file = job.log.find((e) => e.ok && !e.gone && fileOf(e.message)), press = `run ${job.id}`;
      if (file) all.push({ tab: "files", key: job.id, pc, value: fileOf(file.message)!, press, end: file === last ? end : 0, mine: file === last && ((pressed.get(press) ?? Infinity) < end || byMe(job.id, "지금 백업 누름", end, before ? Date.parse(before.at) : 0)) });
      report ||= runs.some((e) => dayOf(e.at) === yesterday) || (!!drilled && dayOf(drilled.at) === yesterday);
    }
    if (report) all.push({ tab: "daily", key: `day ${pc}`, pc, value: dayOf(now) });
  }
  return all;
}

function look() {
  if (!input?.jobs) return;
  const { list, jobs, view } = input, now = Date.now(), looking = !document.hidden;
  for (const { id, online } of list) if (since.get(id)?.online !== online) since.set(id, { online, at: now });
  seen ??= read();
  const known = new Set(seen.pcs), fresh = new Set<string>();
  for (const { tab, key, pc, value, state, press, end = 0, mine } of signsOf(input, now)) {
    const its = (seen.tabs[tab] ??= {}), was = its[key];
    if (was === value) continue;
    if (!known.has(pc) || mine || (tab === view && looking) || (state && (was === undefined || value < was))) {
      its[key] = value;
      if (press && (pressed.get(press) ?? Infinity) < end) pressed.delete(press); // the next one starts by itself
    } else fresh.add(tab);
  }
  // Of a PC that is seen for the first time all there is counts as seen, once it has told of its backups.
  const having = new Set(jobs.map((job) => job.pc));
  for (const { id, online } of list) if (online && !known.has(id) && (!id || having.has(id) || now - since.get(id)!.at >= AWAY)) seen.pcs.push(id);
  keep(seen);
  const next = [...fresh].filter((tab) => tab !== view).sort().join();
  if (next === tabs) return;
  tabs = next;
  for (const tell of listeners) tell();
}

export function useNews({ list, jobs, acts, view }: Input): string[] {
  useEffect(() => { input = { list, jobs, acts, view }; look(); }, [list, jobs, acts, view]);
  useEffect(() => {
    const timer = setInterval(look, LOOK), other = (e: StorageEvent) => { if (e.key === SEEN) { const { pcs = [], tabs = {} } = seen ?? {}, more = read(); seen = { pcs: [...new Set([...pcs, ...more.pcs])], tabs: Object.fromEntries([...new Set([...Object.keys(tabs), ...Object.keys(more.tabs)])].map((tab) => [tab, { ...tabs[tab], ...more.tabs[tab] }])) }; look(); } }; // seen in another window
    document.addEventListener("visibilitychange", look);
    window.addEventListener("storage", other);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", look); window.removeEventListener("storage", other); };
  }, []);
  const now = useSyncExternalStore((tell) => { listeners.add(tell); return () => listeners.delete(tell); }, () => tabs);
  return useMemo(() => (now ? now.split(",") : []), [now]);
}

// ---- Disks that are getting full ----

const letter = (dir: string) => /^[a-z]:/i.exec(dir)?.[0].toUpperCase() ?? /^(\\\\[^\\]+\\[^\\]+|\/(Volumes|mnt)\/[^/]+|\/(run\/)?media\/[^/]+\/[^/]+)/.exec(dir)?.[0] ?? "/";
// The same ones, each once, as at the top of the page for the disks: every disk and cloud account with too little room for what is still to come. In words, one line for each; of a PC that is away nothing is known.
export function useFull(list: PcView[], jobs: JobView[]): string[] {
  return useMemo(() => {
    const all = new Map<string, { short: number; text: string }>(), online = new Map(list.filter((p) => p.online).map((p) => [p.id, p.name]));
    for (const job of jobs) for (const { id, dest, drive } of [...placesOf(job), { id: "temp", dest: job.tempDir ?? "", drive: undefined }]) {
      const pc = job.pc ?? "", room = job.rooms?.[id];
      if (!room?.short || !online.has(pc)) continue;
      const name = drive ? cloudName(drive) : dest ? letter(dest) : room.disk ?? "", key = `${pc} ${drive ? room.disk ?? name : name}`;
      if ((all.get(key)?.short ?? 0) >= room.short) continue;
      all.set(key, { short: room.short, text: [list.length > 1 && online.get(pc), dest || drive ? tr(name) : tr("중간 저장 폴더"), room.free !== null && tr(`남은 용량 ${bytes(room.free)}`)].filter(Boolean).join("\u2002") });
    }
    return [...all.values()].sort((a, b) => b.short - a.short).map(({ text }) => text);
  }, [list, jobs]);
}
