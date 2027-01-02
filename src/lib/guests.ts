import { storePath } from "./store-path";
import fs from "node:fs/promises";
import path from "node:path";
import { backups as inBucket, drop, intactBucket, roomInBucket } from "./bucket";
import { allStores, asJob, inside, ownStore, titled, usesOf } from "./depot-place";
import { onlyOurs, sentOnly, untouched } from "./disk-files";
import { type Located, locate, onDisk } from "./download";
import { ask, backups as inDrive, intact, remove } from "./drive";
import { arrive, forgetMark, refuseLocked } from "./file-marks";
import { FIXED } from "./fixed";
import { DRIVE } from "./google";
import { fold, windows } from "./platform";
import { plainName, signsIn } from "./steps";
import { addAct, type Data, read, update } from "./store";
import type { Depot, Guest, Job, Look } from "./types";
import { folderIn } from "./places";
import { driveFolderId } from "./validate";

// Backup files in copy stores that no backup of this PC looks after: they came from another PC, or lie in a cloud. What is known of them is only in this list. Without it nothing here is touched.
// They belong to the folder or the cloud itself, not to the entry in the list of stores: one that is registered again has them again.
export const GUEST = "guest "; // before its id, where the place of a file is asked for
export const rootOf = ({ dest, drive }: Pick<Depot, "dest" | "drive">) => {
  if (!drive) return `folder ${windows ? dest.toLowerCase().replace(/\\+$/, "") : fold(dest).replace(/(.)\/+$/, "$1")}`;
  const { s3 } = drive;
  if (!s3 && !folderIn(drive.folder)) return "";
  return `cloud ${s3 ? [s3.kind, s3.accessKey, s3.region, s3.bucket, s3.prefix].join("|") : `google|${driveFolderId(drive.folder)}`}`;
};
// The store in which it is shown, and only there: of several for the same folder the one that its card is linked to.
export function shelfOf(d: Pick<Data, "depots" | "cardClouds" | "jobs">, { root, job }: Pick<Guest, "root" | "job">): Depot | undefined {
  const all = allStores(d).filter((one) => one.copy && ownStore(one, job.id) && rootOf(one) === root);
  if (all.length < 2) return all[0];
  const mine = d.jobs.filter((j) => j.id === job.id);
  return all.find((one) => "owner" in one || d.cardClouds?.some((s) => s.owner === job.id && s.link === one.id) || usesOf(one.id, mine).length > 0) ?? all[0];
}
// As if it were a backup with only this one file: so the same code sends, finds and deletes it. None of the others there is ever taken for it.
export const cloudJob = (depot: Depot, { id, sub, address, folder }: Pick<Guest, "id" | "sub" | "address" | "folder">): Job =>
  ({ ...asJob(depot), id, draft: undefined, method: folder ? "copy" : "zip", keep: 1_000_000, ...inside(depot, sub, folder, address) });
export const pathOf = (depot: Depot, { sub, name }: Pick<Guest, "sub" | "name">) => path.join(depot.dest, sub, name);
export const guestAt = (depot: Depot, one: Pick<Guest, "sub" | "address">) => (depot.drive ? inside(depot, one.sub, false, one.address).drive!.folder : path.join(depot.dest, one.sub));

export async function guest(place: string): Promise<{ one: Guest; depot: Depot; title: string }> {
  const data = await read(), { guests = [] } = data, depots = allStores(data), one = guests.find((g) => `${GUEST}${g.id}` === place), depot = one && shelfOf(data, one);
  if (!one || !depot) throw new Error("없는 백업 파일");
  if (!depot.drive && one.sub.includes("/")) await storePath(depot.dest, one.sub);
  return { one, depot, title: titled(depots, depot) };
}
export async function locateGuest(place: string): Promise<{ one: Guest; found: Located | undefined }> {
  const { one, depot } = await guest(place);
  if (depot.drive) return { one, found: await locate(cloudJob(depot, one), one.name) };
  await fs.stat(pathOf(depot, one)).catch(() => { throw new Error("백업 파일이 저장 위치에 없음"); });
  return { one, found: await onDisk(pathOf(depot, one), one.name) };
}

// What became of one that the list knows, looked at anew. changed: something is there, and was written since, whatever its size. Throws when it cannot be told: a store that is away has lost nothing.
export async function fateOf(depot: Depot, one: Guest): Promise<"whole" | "changed" | "lost"> {
  if (depot.drive) return !one.set || await (depot.drive.s3 ? intactBucket : intact)(cloudJob(depot, one), one.set) ? "whole" : "lost";
  if (!(await fs.stat(depot.dest).catch(() => null))?.isDirectory()) throw new Error("드라이브나 공유 폴더를 찾을 수 없음");
  const at = pathOf(depot, one), there = await fs.lstat(at).catch((e: NodeJS.ErrnoException) => { if (e.code !== "ENOENT") throw e; });
  return !there ? "lost" : await untouched(at, Date.parse(one.came), one.bytes, true).then(() => "whole" as const, () => "changed" as const);
}

// Whether it is still in the cloud, as it was last seen. Asked again in the background, and never waited for.
const seen = new Map<string, { at: number; there: boolean }>();
function stillThere(depot: Depot, one: Guest) {
  const now = seen.get(one.id);
  if (!now || Date.now() - now.at > FIXED.cloud) {
    seen.set(one.id, { at: Date.now(), there: now?.there ?? true });
    const job = cloudJob(depot, one);
    void (depot.drive!.s3 ? intactBucket : intact)(job, one.set!).then((there) => { seen.set(one.id, { at: Date.now(), there }); }, (e) => console.error("guest not looked at", (e as Error).message));
  }
  return seen.get(one.id)!.there;
}

export type Shown = { one: Guest; depot: Depot; title: string; key: string; look?: () => Promise<unknown>; whole?: boolean };
// Those that are there now.
export async function guestsNow(card?: string, cached = false): Promise<Shown[]> {
  const data = await read(), { guests = [] } = data, depots = allStores(data);
  return (await Promise.all(guests.map(async (one): Promise<Shown[]> => {
    if (card && one.job.id !== card) return [];
    const depot = shelfOf(data, one);
    if (!depot) return [];
    const its = { one, depot, title: titled(depots, depot), key: `${GUEST}${one.id}` };
    if (depot.drive && cached) return seen.get(one.id)?.there ? [{ ...its, whole: true }] : [];
    if (depot.drive && card) {
      try {
        const there = await (depot.drive.s3 ? intactBucket : intact)(cloudJob(depot, one), one.set!);
        seen.set(one.id, { at: Date.now(), there });
        return there ? [{ ...its, whole: true }] : [];
      } catch { return []; }
    }
    if (depot.drive) return stillThere(depot, one) ? [{ ...its, whole: true }] : [];
    if (one.sub.includes("/") && !await storePath(depot.dest, one.sub).catch(() => false)) return [];
    const at = pathOf(depot, one);
    return (await fs.stat(at).catch(() => null)) ? [{ ...its, look: () => untouched(at, Date.parse(one.came), one.bytes) }] : [];
  }))).flat();
}

export const addGuest = (one: Guest, quiet = false, previous?: Guest, lost?: string, look: Look = {}) => update((d) => {
  for (const id of [lost, previous?.id]) if (id) forgetMark(d, { job: one.job.id, place: `${GUEST}${id}`, name: d.guests?.find((g) => g.id === id)?.name ?? one.name });
  arrive(d, look, { job: one.job.id, place: `${GUEST}${one.id}`, name: one.name });
  if (lost) d.guests = d.guests?.filter((g) => g.id !== lost); // it was there no more: this one came in its stead
  if (previous) {
    const index = d.guests?.findIndex((g) => g.id === previous.id && g.set === previous.set && g.root === one.root && g.job.id === one.job.id && plainName(g.name) === plainName(one.name)) ?? -1;
    if (index < 0) throw new Error("같은 이름의 다른 파일");
    d.guests![index] = one;
  } else (d.guests ??= []).push(one);
  if (quiet) return;
  const depot = shelfOf(d, one);
  addAct(d, { id: one.job.id, name: one.job.name }, `백업 파일 받음 ${one.name}`, "ok", undefined, { kind: "copy", facts: [["영구 저장소", depot ? titled(d.depots ?? [], depot) : one.sub], ["원래 PC", one.job.pc]], size: one.bytes });
});

// Deletes one, under the same rule as every backup file: only when it is as it was brought there.
// Restrict both removal and failed-transfer cleanup to this upload's own set.
export async function removeUpload(depot: Depot, one: Guest) {
  if (!one.set) throw new Error("없는 백업 파일");
  const job = cloudJob(depot, one);
  if (depot.drive?.s3) {
    const b = (await inBucket(job)).find((item) => item.set === one.set && item.name === one.name);
    if (!b) throw new Error("없는 백업 파일");
    await sentOnly(job, b);
    await drop(job, b);
  } else {
    const b = (await inDrive(job, driveFolderId(job.drive!.folder))).find((item) => item.set === one.set);
    if (!b) throw new Error("없는 백업 파일");
    if (b.folder) await onlyOurs(job, b.set, b.files[0].id);
    for (const f of b.files) await remove(job, f.id);
  }
}

export async function checkCopyPath(root: string, file: string) {
  const relative = path.relative(root, file);
  if (path.isAbsolute(relative) || relative.startsWith(".." + path.sep) || !relative.includes(path.sep)) throw new Error("영구 저장소 밖의 폴더");
  const sub = path.dirname(relative).split(path.sep).join("/");
  if (sub.includes("/")) await storePath(root, sub);
  const [top, real] = await Promise.all([fs.realpath(root), fs.realpath(file)]);
  if (real !== path.join(top, relative)) throw new Error("영구 저장소 밖의 폴더");
}

export async function dropGuest(place: string, expected?: { id: string; name: string }): Promise<number> {
  const { one, depot, title } = await guest(place), { drive } = depot;
  if (expected && (one.job.id !== expected.id || one.name !== expected.name)) throw new Error("없는 백업 파일");
  await refuseLocked({ job: one.job.id, place, name: one.name });
  if (expected && drive && (!one.set || !(await (drive.s3 ? intactBucket : intact)(cloudJob(depot, one), one.set)))) throw new Error("백업할 때와 내용이 달라 삭제 불가");
  if (!drive) {
    const at = pathOf(depot, one);
    if (expected) await checkCopyPath(depot.dest, at);
    if (await fs.stat(at).catch(() => null)) {
      await untouched(at, Date.parse(one.came), one.bytes, !!expected);
      await fs.rm(at, { recursive: true, force: true, maxRetries: 3 });
      await fs.rmdir(path.dirname(at)).catch(() => {}); // stays while something is in it
    }
  } else await removeUpload(depot, one);
  await update((d) => {
    d.guests = d.guests?.filter((g) => g.id !== one.id);
    forgetMark(d, { job: one.job.id, place, name: one.name });
    addAct(d, { id: one.job.id, name: one.job.name }, `백업 파일 삭제 ${one.name} (${title})`);
  });
  seen.delete(one.id);
  return one.bytes;
}

// The free room of a cloud. Null: it does not tell.
export async function freeIn(job: Job): Promise<number | null> {
  const { s3 } = job.drive!;
  if (s3) return signsIn(s3) ? (await roomInBucket(s3))?.free ?? null : null;
  const { storageQuota: { limit, usage } = {} } = await (await ask(job, `${DRIVE}/about?fields=storageQuota`)).json() as { storageQuota?: { limit?: string; usage?: string } };
  return limit ? Math.max(0, Number(limit) - Number(usage)) : null;
}
