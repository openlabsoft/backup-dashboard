import { archivedOf } from "./archive-plan";
import { lookAt } from "./clock";
import { copyView } from "./copies";
import { titled } from "./depot-place";
import { cloudsFor, shown } from "./depots";
import { ready, seen as files } from "./disk-files";
import { sitsOf } from "./disk-hardware";
import { drillHome, drillView } from "./drill";
import { keptOf } from "./drill-kept";
import { dockerDrill } from "./drill-kinds";
import { starts } from "./filename";
import { isHeld } from "./held";
import { isOver } from "./odd";
import { isMany, placesOf, spread } from "./places";
import { preJob } from "./pre";
import { roomsOf, together } from "./room";
import { nextDrill, nextTime, quietUntil } from "./schedule";
import { judge, probe } from "./status";
import { storeNotes } from "./store-fault";
import { cloudName, steps } from "./steps";
import { read, shared, tempOf } from "./store";
import { sameFolder } from "./validate";
import type { Depot, Drive, During, In, Job, JobView, RoomView, RunState } from "./types";
import { wayOf } from "./ways";

// How all backups stand, as the page and the other PCs are told.

function cancelView(id: string): JobView["cancel"] {
  const current = shared.runs.get(id);
  if (!current || current.final) return null;
  return current.abort.signal.aborted ? "going" : "can";
}

// While a backup runs, its own files are in the way for a moment.
const calm = (rooms: Record<string, RoomView>) => Object.fromEntries(Object.entries(rooms).map(([id, r]) => [id, { ...r, short: 0 as const }]));

// Only what the steps depend on, and nothing that is secret.
const duringOf = ({ type, method, drive, gone, configFile, latest, service, dest, placeId, placeOff, more, via, extras, called, lock }: Job): During => ({ type, method, gone, configFile, latest, service, dest, placeId, placeOff, via, extras, called, ...(lock && { lock: { on: lock.on } }), ...(drive && { drive: shown(drive) }), ...(more && { more: more.map((p) => ({ ...p, ...(p.drive && { drive: shown(p.drive) }) })) }) });

let firstSeen = new Map<string, number>();

export async function list(known?: Awaited<ReturnType<typeof read>>): Promise<JobView[]> {
  const data = known ?? await read();
  const { jobs, state, logs, trials, ways, depots = [] } = data;
  if (Date.now() < quietUntil()) lookAt(quietUntil() + 1);
  const forPage = (drive: Drive) => shown(drive, wayOf({ ways }, drive));
  const twins = (all: Depot[]) => all.length > 0 && { same: all.map((d) => d.id) };
  const called = (link: In): In => { const depot = depots.find((d) => d.id === link.id); return { ...link, ...(depot && { name: titled(depots, depot), ...twins(sameFolder(depots, depot)) }) }; };
  const names = starts(jobs);
  const current = new Map<string, number>();
  const looked = jobs.map((full) => {
    const s = state[full.id] as RunState | undefined;
    const places = placesOf(full), issues: NonNullable<JobView["placeIssues"]> = [];
    const each = spread(full).map((one, i) => {
      const { id } = places[i], found = probe(one, id);
      if (full.draft) return found;
      const slot = `${full.id} ${id}`, cached = files.get(slot);
      const path = `${one.dest}|${one.drive?.folder}|`;
      const problem = cached?.key.startsWith(path) ? cached.value?.problem : undefined;
      const missing = "저장할 위치를 열 수 없음";
      const reason = !ready(one) ? cloudName(one.drive) + " 연결 안 됨" : found?.destOk === false ? missing
        : !one.drive && found?.destOk && problem === missing ? undefined : problem;
      if (reason) {
        const key = JSON.stringify([slot, path, reason]), since = firstSeen.get(key) ?? Date.now();
        current.set(key, since);
        issues.push({ id, reason, since });
      }
      return found;
    });
    const counts = places.map(({ id, drive }, i) => (drive ? s?.saved?.[id]?.count ?? (i ? null : s?.count ?? null) : each[i]?.count ?? null));
    return { each, issues, counts, busy: shared.runs.has(full.id) || s?.status === "running" };
  });
  firstSeen = current;
  const allRooms = together(jobs.map((full, i) => ({ id: full.id, on: full.enabled && !full.draft, busy: looked[i].busy, rooms: roomsOf(full, state[full.id], looked[i].counts, data.usual?.[full.id]?.hold) })));
  return jobs.map((full, nth) => {
    const { each, issues, counts, busy } = looked[nth];
    const job: Job = { ...full, ...(isHeld(full.type) && { password: undefined, hasPassword: !!full.password }), ...(full.lock && { lock: { on: full.lock.on, has: !!full.lock.passes?.length } }), tempDir: tempOf(full), ...(full.drive && { drive: forPage(full.drive) }), ...(full.depot && { depot: called(full.depot) }), ...(full.stores && { stores: full.stores.map((one) => ({ ...one, ...(one.depot && { depot: called(one.depot) }) })) }), ...(full.more && { more: full.more.map((p) => ({ ...p, ...(p.drive && { drive: forPage(p.drive) }), ...(p.depot && { depot: called(p.depot) }) })) }) };
    const s = state[job.id] as RunState | undefined;
    const due = nextTime(job, s);
    const [seen] = each;
    const rooms = busy ? calm(allRooms[nth]) : allRooms[nth];
    const run = shared.runs.get(job.id), notes = storeNotes(full, data);
    return {
      ...job,
      ...(notes.length && { notes }),
      ...(data.usual?.[full.id]?.hold && { hold: data.usual[full.id].hold }),
      ...(isOver(data, full.id) && { over: true as const }),
      ...(issues.length && { placeIssues: issues }),
      cloudStores: cloudsFor(data, job.id),
      sits: sitsOf(full),
      archived: archivedOf(full, data.archived?.[full.id]),
      ownTails: true as const,
      locks: true as const,
      prefix: names.get(job.id),
      ...judge(job, s, due, each, rooms),
      ...(run?.trial && (run.begun ? { status: "running" as const, detail: `${steps(job).find((one) => one.id === run.progress.step)?.name ?? ""} (테스트)` } : { status: "queued" as const, detail: "" })),
      next: due === null ? null : new Date(due || Date.now()).toISOString(),
      calm: !job.draft && !run?.begun && Date.now() < quietUntil() ? new Date(quietUntil()).toISOString() : null,
      lastSuccess: s?.lastSuccess ?? null,
      count: job.drive ? s?.count ?? null : seen?.destOk ? seen.count : null,
      ...(!!full.more?.length && { counts: Object.fromEntries(placesOf(full).map(({ id, drive }, i) => [id, drive || each[i]?.destOk ? counts[i] : null])) }),
      size: s?.size ?? null,
      durationMs: s?.durationMs ?? null,
      progress: run?.begun && (run.trial || s?.status === "running") ? run.progress : null,
      ...(s?.status === "running" && (s.ran || run?.pre) && { during: duringOf(run?.pre ? preJob(s.ran ?? full) : s.ran!) }),
      prePlaces: true as const,
      preTemps: true as const,
      trying: !!run?.trial,
      trial: trials?.[job.id] ?? null,
      stopped: s?.status === "failed" || s?.status === "cancelled" ? s.step ?? null : null,
      laps: s?.laps ?? null,
      cancel: cancelView(job.id),
      saved: isMany(job) ? s?.saved ?? {} : null,
      drillSkipTested: job.drill?.skipTested !== false,
      drillNext: nextDrill(job, s),
      drilled: s?.drill ?? null,
      drilling: drillView(job.id),
      drillHome,
      ...(dockerDrill(job) && { drillDocker: true as const, drillKept: keptOf(data, job.id), drillFolder: true as const }),
      copying: copyView(job.id),
      rooms,
      log: logs?.[job.id] ?? [],
    };
  });
}
