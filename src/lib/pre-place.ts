import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { afresh } from "./changed";
import { notCopying } from "./copies";
import { asJob, inside, key, within } from "./depot-place";
import { sharedFor } from "./depots";
import { roomIn } from "./drive-folder";
import { MOST } from "./limits";
import { openDest } from "./marker";
import { ASIDE, cloudAt, FIRST_PLACE, folderFor, only, placesOf, type Place } from "./places";
import { PRE_NAME } from "./pre";
import { writable } from "./rehearse";
import { placesFor } from "./restore-servers";
import { cannotPut, type PreKind } from "./restore-types";
import { lookAgain } from "./room";
import { addAct, type Data, placeFiles, read, readHistory, shared, tempOf, update } from "./store";
import { onlyFiles } from "./steps";
import type { Job } from "./types";
import { checkPlace, driveFolderId, extraPlace, folder, lacking } from "./validate";

// Where the backup before a restore goes, when that is not where the card saves. It is a place of the card like any other, so its files are listed, locked and restored as all are. But it is switched off and marked `aside`: no ordinary backup goes there, and the other places are called and counted as if it were not there. `preTo` of the card says which one it is, see preJob() in pre.ts.
const KINDS: PreKind[] = ["depot", "copy", "own"];
const sameAt = (a: Pick<Place, "dest" | "drive">, b: Pick<Place, "dest" | "drive">) => (a.dest ? !!b.dest && key(a.dest) === key(b.dest) : !!a.drive && !!b.drive && !!cloudAt(a.drive) && cloudAt(a.drive) === cloudAt(b.drive));

function cardIn(d: Data, id: string): Job {
  const job = d.jobs.find((j) => j.id === id);
  if (!job) throw new Error("없는 백업");
  const why = job.draft ? "설정 필요" : cannotPut(job);
  if (why) throw new Error(why);
  if (shared.updating) throw new Error("버전업 중. 끝난 뒤 가능");
  if (shared.active.has(id)) throw new Error("백업 중. 끝난 뒤 가능");
  notCopying(id);
  return job;
}

// What was chosen, as a place. A folder of a store for copies gets one of its own beside those of the cards, so that it is never taken for a copy.
async function wanted(d: Data, job: Job, kind: PreKind, body: Record<string, unknown>, old?: Place): Promise<Omit<Place, "id">> {
  const files = !!onlyFiles(job), others = d.jobs.filter((j) => j.id !== job.id), depots = d.depots ?? [];
  if (kind === "own") return extraPlace({ ...body, share: "no" }, job, [...others, job, ...depots.map(asJob)], { depots }, files, old);
  const depot = depots.find((one) => one.id === body.depot && !one.copy === (kind === "depot"));
  if (!depot) throw new Error("저장소 선택 필요");
  const lack = depot.pending ? "설정 필요" : lacking(depot);
  if (lack) throw new Error(`저장소 사용 불가. ${lack}`);
  if (kind === "depot") {
    const sent = { share: "yes", depot: depot.id };
    return extraPlace(sent, job, others, await sharedFor(sent, job), files, placesOf(job).find((p) => p.depot?.id === depot.id));
  }
  // Up to version 1308 its name was Korean. One that the card has already stays.
  const korean = inside(depot, `${folderFor(job)} ${PRE_NAME}`, files);
  if ((!depot.drive || depot.drive.s3) && placesOf(job).some((p) => sameAt(p, korean))) return korean;
  const sub = `${folderFor(job)} pre-restore`;
  return inside(depot, sub, files, depot.drive && !depot.drive.s3 ? await roomIn(asJob(depot), driveFolderId(depot.drive.folder), `${job.id} pre`, sub) : undefined);
}

export async function setPrePlace(id: string, body: Record<string, unknown>) {
  const kind = KINDS.find((one) => one === body.kind), d = await read(), job = cardIn(d, id), log = await readHistory(id);
  if (!kind && body.kind !== "card") throw new Error("저장 위치 선택 필요");
  const was = placesOf(job).find((p) => p.id === job.preTo?.place && p.placeOff), mine = kind === "own" && job.preTo?.of === "own" ? was : undefined;
  const place = kind && await wanted(d, job, kind, body, mine), known = place && placesOf(job).find((p) => sameAt(p, place));
  const fresh = typeof body.place === "string" && /^[a-z0-9]{8}$/.test(body.place) ? body.place : randomUUID().slice(0, 8);
  if (place && !known) {
    if (place.dest) {
      for (const at of await placesFor(job)) if (path.isAbsolute(at) && within(place.dest, at)) throw new Error("원본 폴더와 저장할 위치는 서로 안에 들어 있을 수 없음");
      checkPlace({ ...job, more: [...job.more ?? [], { id: fresh, dest: "" }] }, fresh, place.dest, d.jobs.filter((j) => j.id !== id));
      await openDest(only(job, place)); // makes it, and tells whether another backup, or one of another PC, saves there already
    }
  }
  if (place && !known && !job.more?.length && !job.placeId) await placeFiles(id, FIRST_PLACE);
  await update((d) => {
    const job = cardIn(d, id), now: Job = { ...job };
    // One that never got a backup is not kept. The others stay, or their files would be lost from sight.
    const old = job.more?.find((p) => p.id === job.preTo?.place && p.placeOff), empty = old && !log.some((e) => e.ok && !e.gone && e.names?.[old.id]);
    let more = job.more ?? [];
    if (empty && old.id !== known?.id) { more = more.filter((p) => p !== old); if (now.called) now.called = Object.fromEntries(Object.entries(now.called).filter(([at]) => at !== old.id)); }
    delete now.preTo;
    if (place && kind) {
      const at = known?.id ?? (placesOf(job).some((p) => p.id === fresh) && !(empty && old.id === fresh) ? randomUUID().slice(0, 8) : fresh);
      if (!known) {
        if (more.filter((p) => p.aside).length >= MOST.places) throw new Error(`저장 위치는 ${MOST.places}곳까지`);
        more = [...more, { id: at, placeOff: true, aside: true, ...place }];
        now.called = { ...now.called, [at]: ASIDE };
      } else if (kind === "own" && place.drive) more = more.map((p) => (p.id === at ? { ...p, ...place } : p)); // other keys
      now.preTo = { place: at, of: kind, ...(kind !== "own" && { depot: String(body.depot) }) };
    }
    if (more.length) now.more = more; else delete now.more;
    afresh(d, id, job, now);
    addAct(d, now, `${ASIDE} 변경`);
    d.jobs[d.jobs.indexOf(job)] = now;
  });
  lookAgain();
  shared.changed?.();
}

// Where that backup is made before it goes to its place. Nothing: where the others of the card are. The setting of the card stays as it is.
const APART = "중간 저장 폴더와 원본 폴더, 저장할 위치는 서로 안에 들어 있을 수 없음";
export async function setPreTemp(id: string, body: Record<string, unknown>) {
  const job = cardIn(await read(), id), dir = body.dir ? folder(body.dir, "중간 저장 폴더") : "";
  const check = async (job: Job) => { if (dir && [job.source, ...job.also ?? [], ...(await placesFor(job)).filter((at) => path.isAbsolute(at)), ...placesOf(job).map((p) => p.dest)].some((at) => at && within(dir, at))) throw new Error(APART); };
  await check(job);
  if (dir) await mkdir(dir, { recursive: true }).catch((e: NodeJS.ErrnoException) => { throw new Error(`중간 저장 폴더를 열 수 없음: ${dir} (${e.code})`); });
  if (dir) await writable(dir, "중간 저장 폴더");
  await update((d) => {
    const job = cardIn(d, id), now: Job = { ...job };
    if (dir && placesOf(job).some((p) => p.dest && within(dir, p.dest))) throw new Error(APART); // chosen in the meantime
    if (dir && key(dir) !== key(tempOf(job))) now.preTemp = dir; else delete now.preTemp;
    addAct(d, now, "복원 전 백업의 중간 저장 폴더 변경");
    d.jobs[d.jobs.indexOf(job)] = now;
  });
  lookAgain();
  shared.changed?.();
}