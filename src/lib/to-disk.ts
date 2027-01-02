import { foldersOf } from "./folder-history";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { always, commit, remark, sleep, wentAway } from "./cancel";
import { type Done, fillPerforce, fillServer, type Mark, type Phase, stamp, svnOff, zipStamp } from "./fill";
import { isChanged } from "./chain";
import { trim } from "./chain-trim";
import { linksOf } from "./chain-log";
import { markOf, nameIt, soundOf } from "./chain-zip";
import { zipStart } from "./filename";
import { isPre, PRE } from "./pre";
import { backupGitea, copyChecked, inTemp } from "./gitea";
import { dropWork, isSame, type Marker, openDest, readDest, saveMarker, WORK, WORK_ZIP } from "./marker";
import { additive, COMMON, copy, dropSkipped, robocopySkip, sameFolder, STRICT } from "./robocopy";
import { folderSize } from "./status";
import { isMade } from "./steps";
import { checkSvn, hotcopy } from "./svn";
import { lockedHere, lostHere, unlocked } from "./file-marks";
import { mayReuse, sizeOfOriginal, spared } from "./odd";
import { clear, dropper, MIRROR, names, tidy } from "./sync";
import { makeFolder, makeZip } from "./to-cloud";
import { fingerprint } from "./zip";
import type { Job } from "./types";

// Backups to a disk or a shared folder.
export const UNCHANGED = "바뀐 파일이 없어 새로 저장하지 않음";

async function isFolder(p: string) {
  return (await fs.stat(p).catch(() => null))?.isDirectory() ?? false;
}

// A backup that fails or is cancelled leaves nothing at its place. When that cannot be reached any more, it is done when the program begins again, or by the next backup.
async function orNothing<T>(job: Job, marker: Marker, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (e) {
    await always(() => dropWork(job, marker)).catch((problem) => console.error("unfinished backup not removed", job.id, problem));
    throw e;
  }
}

// Gives what is finished its name, and writes down that it is there. Without that it would be a file nobody knows.
async function settle(job: Job, marker: Marker, work: string, name: string, print?: string) {
  const at = path.join(job.dest, name);
  await fs.rename(work, at);
  marker.snapshots.push(name);
  await saveMarker(job, Object.assign(marker, job.pre ? { from: undefined } : { print, of: print && name, from: undefined })).catch(async (e) => {
    marker.snapshots.pop();
    await always(() => fs.rm(at, { recursive: true, force: true, maxRetries: 3 })).catch((problem) => console.error("backup without a note not removed", at, problem));
    throw e;
  });
}

// One that is over the number to keep.
async function takeAway(dest: string, name: string) {
  const at = path.join(dest, name), there = await fs.stat(at).catch(() => null);
  await fs.rm(at, { recursive: true, force: true, maxRetries: 3 });
  if (there) wentAway(name, there.isFile() ? there.size : undefined);
}

// The same where some hold only what changed: one that a later one needs stays. False when there are none of them.
async function removeUnneeded(job: Job, marker: Marker) {
  const all = [{ at: job, saved: marker }];
  for (const at of job.depot?.previous?.length ? foldersOf(job).slice(1) : []) all.push({ at, saved: await readDest(at, true) });
  if (!all.some(({ saved }) => saved.snapshots.some(isChanged))) return false;
  const links = await linksOf(job.id), newest: { at: Job; saved: Marker; name: string; good: boolean }[] = [];
  for (const { at, saved } of all) { const sound = await soundOf(at, saved.snapshots, links); for (const name of saved.snapshots.toReversed()) newest.push({ at, saved, name, good: sound.has(name) }); }
  await trim(job, newest, async ({ at, saved, name }) => {
    await takeAway(at.dest, name);
    saved.snapshots = saved.snapshots.filter((one) => one !== name);
    await saveMarker(at, saved);
  });
  return true;
}

// Only files this program made and listed in the marker are ever removed. The new backup is safe by now: a problem with the old ones does not make it fail.
async function removeOld(job: Job, marker: Marker, phase: Phase) {
  await phase("old");
  try {
    if (await removeUnneeded(job, marker)) return;
    const all = [{ at: job, saved: marker }]; // the oldest first
    if (job.depot?.previous?.length) for (const at of foldersOf(job).slice(1)) {
      if (!(await fs.lstat(at.dest)).isDirectory()) throw new Error("백업 파일 확인 불가");
      all.unshift({ at, saved: await readDest(at, true) });
    }
    // Locked ones stay and are not counted. That is looked at before each one that goes.
    const free = async () => { const locked = await lockedHere(job); return all.flatMap(({ at, saved }) => saved.snapshots.filter((name) => !locked.has(name)).map((name) => ({ at, saved, name }))); };
    for (let left = await free(); left.length > job.keep; left = await free()) {
      const { at, saved, name } = left[0];
      await takeAway(at.dest, name);
      await lostHere(job, name);
      saved.snapshots = saved.snapshots.filter((one) => one !== name);
      await saveMarker(at, saved);
    }
  } catch (e) {
    console.error("old backups not removed", e);
    remark(`오래된 백업은 지우지 못함. ${(e as Error).message}`);
  }
}

// Gives the finished zip its name, then removes what is over the number to keep.
async function keepZip(job: Job, marker: Marker, work: string, phase: Phase, print?: string): Promise<Done> {
  const fresh = () => `${zipStart(job)}${markOf(job)}-${zipStamp()}.zip`;
  let name = fresh();
  // Two small backups can finish within the same second.
  while (existsSync(path.join(job.dest, name))) {
    await sleep(1000);
    name = fresh();
  }
  commit();
  await nameIt(job, name);
  await settle(job, marker, work, name, print);
  const { size } = await fs.stat(path.join(job.dest, name));
  await removeOld(await spared(job, size), marker, phase);
  return { message: `${name} 파일로 저장 완료`, size };
}

// The same for a finished folder.
async function keepFolder(job: Job, marker: Marker, work: string, phase: Phase, print?: string): Promise<Done> {
  const fresh = () => (job.pre ? `${zipStart(job)}${PRE}-${zipStamp()}` : job.prefix === undefined ? stamp() : `${job.prefix}-${zipStamp()}`);
  let name = fresh();
  // Two small backups can finish within the same second.
  while (existsSync(path.join(job.dest, name))) {
    await sleep(1000);
    name = fresh();
  }
  commit();
  await settle(job, marker, work, name, print);
  const at = path.join(job.dest, name);
  let size: number | undefined;
  await removeOld(await spared(job, async () => (size = await folderSize(at))), marker, phase);
  await phase("size");
  // Only for display: the backup is already complete.
  size ??= await folderSize(at).catch(() => undefined);
  return { message: `${name} 폴더에 저장 완료`, size };
}

// Full: updates the oldest backup instead of copying everything again. A zip cannot be updated; it is removed at the end.
// size: how big the new one is going to be. The oldest one stays when that is odd.
async function begin(job: Job, marker: Marker, work: string, size: () => Promise<number>) {
  const free = await unlocked(job, marker.snapshots), [old] = free;
  const fresh = free.length < job.keep || old.endsWith(".zip") || !(await mayReuse(job, size)) || (await lockedHere(job)).has(old);
  await saveMarker(job, Object.assign(marker, { from: fresh ? "" : old }));
  if (fresh) return fs.mkdir(work);
  await fs.rename(path.join(job.dest, old), work);
  wentAway(old); // from now on there is no such backup, whatever becomes of the new one
  marker.snapshots = marker.snapshots.filter((name) => name !== old);
  await lostHere(job, old);
}

// The one folder that is kept equal to the original. What is gone from there leaves last, when everything else has arrived.
async function runSync(given: Job, phase: Phase, mark: Mark): Promise<Done> {
  let job = given;
  const marker = await openDest(job);
  const mirror = path.join(job.dest, MIRROR);
  let print: string | undefined;
  if (job.type === "svn") {
    checkSvn(job);
    await phase("diff");
    print = `sync ${await fingerprint(job.source, [])}`;
    if (marker.synced && marker.print === print && existsSync(mirror)) return { message: UNCHANGED };
  }
  job = await spared(job, () => sizeOfOriginal(given));
  await saveMarker(job, Object.assign(marker, { print: undefined, of: undefined }));
  await fs.mkdir(mirror, { recursive: true });
  await tidy(job).catch((e) => console.error("gone files not tidied", e));
  const drop = dropper(job, stamp());
  let gone = 0;
  let same = false;
  if (job.type === "svn") {
    await hotcopy(job.program, job.source, mirror, phase, svnOff(job, phase, mark), async (name, must) => {
      gone++;
      await drop(name, must);
    });
  } else if (job.type === "folder") {
    await phase("diff");
    const skip = job.skip ?? [];
    let original = await names(job.source, skip);
    gone = await clear(original, mirror, drop, true);
    await phase("copy");
    same = !((await copy(job, job.source, mirror, [], robocopySkip(job), additive(COMMON), true)) & 1);
    await phase("gone");
    original = await names(job.source, skip); // what came meanwhile was perhaps copied
    gone += await clear(original, mirror, drop);
  } else {
    let original = new Map() as Awaited<ReturnType<typeof names>>;
    await fillServer(job, mirror, phase, mark, async (found) => {
      original = found;
      gone = await clear(found, mirror, drop, true);
    });
    await phase("gone");
    gone += await clear(original, mirror, drop);
  }
  commit();
  await saveMarker(job, Object.assign(marker, { synced: true, print }));
  await phase("size");
  const size = await folderSize(mirror).catch(() => undefined);
  const what = job.type === "svn" ? "것" : "파일";
  const left = gone ? `원본에서 지운 ${what} ${gone.toLocaleString("ko-KR")}개${job.gone === "delete" ? "는 함께 삭제" : job.gone === "keep" ? "는 유지" : "는 지운 파일 폴더로 이동"}` : "";
  return { message: `${same ? "바뀐 파일이 없음" : `${MIRROR} 폴더를 원본과 같게 맞춤`}${left && `. ${left}`}`, size };
}

// Starts with nothing: a new zip or folder, filled by `fill`. Nothing is left of it when that fails.
async function fromNothing(job: Job, zip: boolean, fill: (work: string) => Promise<void>) {
  const marker = Object.assign(await openDest(job), { from: "" });
  await saveMarker(job, marker);
  // Left by a backup that was cut off, of this kind or of another one.
  await fs.rm(path.join(job.dest, WORK_ZIP), { force: true });
  await fs.rm(path.join(job.dest, WORK), { recursive: true, force: true, maxRetries: 3 });
  const work = path.join(job.dest, zip ? WORK_ZIP : WORK);
  if (!zip) await fs.mkdir(work);
  try {
    await fill(work);
  } catch (e) {
    await fs.rm(work, { recursive: true, force: true, maxRetries: 3 }).catch(console.error);
    throw e;
  }
  return { marker, work };
}

// What the program makes itself: in the folder for that first, and copied to its place when it is finished. So nothing is ever half made there, and a server is off no longer than it takes here.
async function runMade(job: Job, phase: Phase, mark: Mark): Promise<Done> {
  const marker = await openDest(job);
  let print: string | undefined;
  if (job.type === "svn" || job.type === "folder") {
    if (job.type === "svn") checkSvn(job);
    await phase("diff");
    print = diskPrint(job, await fingerprint(job.source, job.skip ?? []));
    if (!job.pre && isSame(marker, print) && (job.type === "svn" || marker.of?.endsWith(".zip"))) return { message: job.type === "svn" ? "바뀐 것이 없어 새로 저장하지 않음" : UNCHANGED };
  }
  if (job.type === "gitea") return backupGitea(job, phase, mark, (zip) => keepZipOf(job, zip, phase, print));
  return inTemp(job, async (own) => {
    if (job.type === "forgejo" || job.method === "zip") {
      const zip = path.join(own, "backup.zip");
      await makeZip(job, zip, phase, mark);
      return keepZipOf(job, zip, phase, print);
    }
    const folder = path.join(own, "files");
    await makeFolder(job, folder, phase, mark);
    await phase("put");
    const { marker, work } = await fromNothing(job, false, async (work) => {
      await copy(job, folder, work, [], [], STRICT, true);
      if (!(await sameFolder(folder, work, []))) throw new Error("저장한 파일이 원본과 다름");
    });
    return orNothing(job, marker, () => keepFolder(job, marker, work, phase, print));
  });
}

// Every way of backing up to a disk. The rest of it is for folders with a date, of which the oldest is brought up to date when there are enough.
export async function runDisk(job: Job, phase: Phase, mark: Mark): Promise<Done> {
  if (isMade(job)) return runMade(job, phase, mark);
  if (job.method === "sync") return runSync(job, phase, mark);
  const marker = await openDest(job);
  const work = path.join(job.dest, WORK);
  const unfinished = await isFolder(work);
  await fs.rm(path.join(job.dest, WORK_ZIP), { force: true }); // left by the other way of backing up
  const newest = marker.snapshots.findLast((name) => !isPre(name));

  const skip = robocopySkip(job);

  if (job.type === "folder") await phase("diff");
  if (!job.pre && job.type === "folder" && newest && !newest.endsWith(".zip") && !unfinished) {
    if (await sameFolder(job.source, path.join(job.dest, newest), skip)) return { message: UNCHANGED };
  }
  let print: string | undefined;
  if (job.type === "svn") {
    checkSvn(job);
    await phase("diff");
    print = `${job.method} ${await fingerprint(job.source, [])}`;
    if (!job.pre && isSame(marker, print) && !unfinished) return { message: "바뀐 것이 없어 새로 저장하지 않음" };
  }
  await saveMarker(job, marker);
  return orNothing(job, marker, async () => {
    if (!unfinished) await begin(job, marker, work, () => sizeOfOriginal(job));
    if (job.type === "perforce" && job.method !== "copy") await fillPerforce(job, work, phase, mark);
    else if (job.type === "perforce" || job.type === "gitea") await fillServer(job, work, phase, mark);
    else if (job.type === "svn") await hotcopy(job.program, job.source, work, phase, svnOff(job, phase, mark));
    else {
      await phase("copy");
      await dropSkipped(work, job.skip ?? []);
      await copy(job, job.source, work, [], skip, COMMON, true);
    }
    return keepFolder(job, marker, work, phase, print);
  });
}

// What the original looks like for a backup on a disk; `looks` is its fingerprint.
export const diskPrint = (job: Job, looks: string) => (job.type === "svn" ? `${job.method} ${looks}` : looks);
export async function isKept(job: Job, print: string) {
  const marker = await openDest(job);
  return job.method === "sync" ? !!marker.synced && marker.print === print && existsSync(path.join(job.dest, MIRROR)) : isSame(marker, print);
}

// Stores what was made on this PC before, for a backup that goes to several places: a zip, or a folder.
export async function keepZipOf(job: Job, zip: string, phase: Phase, print?: string): Promise<Done> {
  const { marker, work } = await fromNothing(job, true, (work) => copyChecked(zip, work, phase));
  return orNothing(job, marker, () => keepZip(job, marker, work, phase, print));
}
// `alive`: see drive-folder.ts.
export async function keepFolderOf(given: Job, from: string, phase: Phase, print?: string, alive?: (at: string) => boolean): Promise<Done> {
  let job = given;
  const marker = await openDest(job);
  await fs.rm(path.join(job.dest, WORK_ZIP), { force: true });
  if (job.method !== "sync") {
    const work = path.join(job.dest, WORK);
    await saveMarker(job, marker);
    return orNothing(job, marker, async () => {
      if (!(await isFolder(work))) await begin(job, marker, work, () => folderSize(from));
      await copy(job, from, work, [], [], STRICT, true);
      return keepFolder(job, marker, work, phase, print);
    });
  }
  const mirror = path.join(job.dest, MIRROR);
  job = await spared(job, () => folderSize(from));
  await saveMarker(job, Object.assign(marker, { print: undefined, of: undefined }));
  await fs.mkdir(mirror, { recursive: true });
  await tidy(job).catch((e) => console.error("gone files not tidied", e));
  const away = dropper(job, stamp());
  const drop: typeof away = async (name, must) => (alive?.(name) ? fs.rm(path.join(mirror, name), { recursive: true, force: true, maxRetries: 3 }) : away(name, must));
  const original = await names(from);
  await clear(original, mirror, drop, true);
  await copy(job, from, mirror, [], [], additive(STRICT), true);
  await clear(original, mirror, drop);
  commit();
  await saveMarker(job, Object.assign(marker, { synced: true, print }));
  return { message: `${MIRROR} 폴더를 원본과 같게 맞춤`, size: await folderSize(mirror).catch(() => undefined) };
}
