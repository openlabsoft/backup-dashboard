import fs from "node:fs/promises";
import path from "node:path";
import { again, check, clean, isCancel, stopped } from "./cancel";
import { type Done, type Mark, type Phase, ranOut } from "./fill";
import { backupGitea, byItself, inTemp } from "./gitea";
import { openDest } from "./marker";
import { only, placesOf, titleOf } from "./places";
import { nextTime } from "./schedule";
import { fileOf, isStraight, packsTwice } from "./steps";
import { checkSvn } from "./svn";
import { isThere, makeFolder, makeZip, pack, printOf, reachCloud, runDrive, sendFolder, sendZip } from "./to-cloud";
import { diskPrint, isKept, keepFolderOf, keepZipOf, runDisk, UNCHANGED } from "./to-disk";
import { fingerprint } from "./zip";
import type { Job, RunState, Saved } from "./types";

// A backup that goes to several places. A server is switched off once and the backup is made once, on this PC; then every place gets it.
// A place that has a problem does not keep the others from theirs. The backup as a whole has failed then, and is tried again only for that place.
type Made = { zip?: string; folder?: string; alive?: (at: string) => boolean };
type One = { i: number; id: string; job: Job };

// Those that are still without the last backup, when it is only tried again. Not when the next one is due anyway: then all get a new one.
function left(job: Job, state: RunState | undefined): string[] {
  const { round } = state ?? {};
  if (!round) return [];
  const next = nextTime({ ...job, wait: undefined }, { ...state!, status: "ok", lastSuccess: round.at, lastSuccessStart: round.at });
  return next !== null && next > Date.now() ? round.done : [];
}

export async function runMany(job: Job, phase: Phase, mark: Mark, state: RunState | undefined, auto: boolean, save: (change: Partial<RunState>) => Promise<unknown>): Promise<Done> {
  const straight = isStraight(job);
  if (!straight && !job.tempDir) throw new Error("중간 저장 폴더가 비어 있음. 설정 저장 필요");
  const all: One[] = placesOf(job).flatMap((place, i) => place.placeOff ? [] : [{ i, id: place.id, job: only(job, place) }]);
  if (!all.length) throw new Error("켜진 저장 위치 한 곳 필요");
  const before = auto ? left(job, state) : [];
  const retried = before.length > 0;
  const saved: Record<string, Saved> = Object.fromEntries(placesOf(job).flatMap(({ id }, i) => {
    const last = state?.saved?.[id] ?? (i ? undefined : state?.lastSuccess && { ok: true, message: "", at: state.lastSuccess, count: state.count, same: state.same });
    return last ? [[id, last]] : [];
  }));
  const round = { at: retried ? state!.round!.at : new Date().toISOString(), done: all.map((one) => one.id).filter((id) => before.includes(id)) };
  let todo = all.filter(({ id }) => !round.done.includes(id));
  const good: Done[] = [];
  const bad: { one: One; e: unknown }[] = [];
  const now = () => new Date().toISOString(), namesAt = (ids: string[]) => Object.fromEntries(ids.flatMap((id) => { const name = fileOf(saved[id].message); return name ? [[id, name]] : []; }));

  const failed = async (one: One, e: unknown) => {
    if (isCancel(e)) throw e;
    check(); // what fails because of a cancel is no failure
    console.error("place failed", job.id, one.id, e);
    bad.push({ one, e });
    saved[one.id] = { ...saved[one.id], ok: false, message: (e as Error).message, at: now() };
    await save({ saved });
  };
  const done = async (one: One, result: Done) => {
    good.push(result);
    round.done.push(one.id);
    saved[one.id] = { ok: true, message: result.message, at: now(), count: result.count, same: result.same };
    await save({ saved, round });
  };
  const inside: Phase = async () => { check(); clean(); }; // the steps of one place are not shown one by one
  // Every place in its turn.
  const deliver = async (work: (one: One) => Promise<Done>) => {
    for (const one of todo) {
      again();
      await phase(`to${one.i}`);
      await work(one).then((result) => done(one, result), (e) => failed(one, e));
    }
  };

  const reach = async () => {
    const there: One[] = [];
    for (const one of todo) await (one.job.drive ? reachCloud(one.job) : openDest(one.job)).then(() => there.push(one), (e) => failed(one, e));
    todo = there;
  };

  // Whether each has it already, for those that can be compared: then nothing is made for it.
  const prints = new Map<string, string>();
  const compare = async () => {
    if (job.pre || (job.type !== "folder" && job.type !== "svn")) return;
    if (job.type === "svn") checkSvn(job);
    await phase("same");
    const looks = await fingerprint(job.source, job.skip ?? []);
    const rest: One[] = [];
    for (const one of todo) {
      const print = one.job.drive ? printOf(one.job, looks) : diskPrint(one.job, looks);
      prints.set(one.id, print);
      if (await (one.job.drive ? isThere(one.job, print, saved[one.id]) : isKept(one.job, print))) await done(one, { ...saved[one.id], message: UNCHANGED });
      else rest.push(one);
    }
    todo = rest;
  };

  const store = ({ zip, folder, alive }: Made) => deliver(({ id, job: one }) => {
    const print = prints.get(id);
    if (!one.drive) return folder ? keepFolderOf(one, folder, inside, print, alive) : keepZipOf(one, zip!, inside, print);
    return folder && one.drive.files ? sendFolder(one, folder, inside, print, { alive }) : sendZip(one, zip!, inside, print);
  });

  const make = async () => {
    if (job.type === "gitea" && (byItself(job) || job.method === "zip")) return backupGitea(job, phase, mark, (zip) => store({ zip }));
    await inTemp(job, async (own) => {
      const zip = path.join(own, "backup.zip"), folder = path.join(own, "files");
      if (job.type === "forgejo" || job.method === "zip") {
        await makeZip(job, zip, phase, mark, todo.map((one) => one.job));
        return store({ zip });
      }
      const how = await makeFolder(job, folder, phase, mark);
      const packed = todo.some((one) => packsTwice(one.job) || (one.job.drive && !one.job.drive.files));
      if (packed) await pack(job, folder, zip, phase);
      const kept = todo.some((one) => !one.job.drive || one.job.drive.files);
      if (!kept) await fs.rm(folder, { recursive: true, force: true, maxRetries: 3 });
      return store({ ...(packed && { zip }), ...(kept && { folder }), alive: how?.alive });
    });
  };

  await reach();
  if (todo.length && straight) await deliver(({ id, job: one }) => (one.drive ? runDrive(one, inside, mark, saved[id]) : runDisk(one, inside, mark)));
  else if (todo.length) {
    await compare();
    if (todo.length) await make();
  }

  if (bad.length) {
    stopped(`to${bad[0].one.i}`);
    const why = bad.map(({ one, e }) => `${titleOf(job, one.id)} 저장 실패 (${one.job.drive ? one.job.drive.folder : one.job.dest}): ${(e as Error).message}`).join(". ");
    const [one] = good, kept: Done | undefined = job.pre && one && { ...one, names: namesAt(round.done) }; // what is there already has to be in the log, as it is not tried again
    throw Object.assign(new Error(round.done.length ? `${why}. 나머지 ${round.done.length}곳은 저장 완료` : why), bad.some(({ e }) => ranOut(e)) && { code: "ENOSPC" }, kept && { kept });
  }
  await save({ round: undefined });
  const fresh = good.find((one) => one.message !== UNCHANGED && !one.message.startsWith("바뀐 것이 없어"));
  const { count, same } = saved[placesOf(job)[0].id] ?? {};
  const names = namesAt(all.map(({ id }) => id));
  return { message: fresh ? `${fresh.message}. 저장 위치 ${all.length}곳 모두 저장 완료` : UNCHANGED, size: good.find((one) => one.size !== undefined)?.size, count, same, names };
}
