import { foldersOf } from "./folder-history";
import fs from "node:fs/promises";
import path from "node:path";
import { backups as inBucket, drop } from "./bucket";
import { backups as inDrive, remove } from "./drive";
import { mayGo } from "./chain-read";
import { notCopying } from "./copies";
import { stopDrill } from "./drill";
import { LOCKED, looksIn, lost } from "./file-marks";
import { readDest, saveMarker } from "./marker";
import { isMany, only, placesOf, titleOf } from "./places";
import { lookAgain } from "./room";
import { cloudName } from "./steps";
import { addAct, forgetAt, forgetFile, read, shared, update } from "./store";
import type { Job, LogEntry } from "./types";
import { driveFolderId } from "./validate";

// Takes one kept backup away for good, wherever it was saved. Only what this program made for this very backup is ever found here.
async function away(job: Job, name: string): Promise<boolean> {
  if (job.depot?.previous?.length) {
    for (const at of foldersOf(job)) if (await away(at, name)) return true;
    return false;
  }
  const { drive } = job;
  if (!drive) {
    const marker = await readDest(job);
    if (!marker.snapshots.includes(name)) return false;
    await fs.rm(path.join(job.dest, name), { recursive: true, force: true, maxRetries: 3 });
    marker.snapshots = marker.snapshots.filter((one) => one !== name);
    await saveMarker(job, marker);
    return true;
  }
  if (drive.s3) {
    const found = (await inBucket(job)).filter((b) => !b.sync && b.name === name);
    for (const b of found) await drop(job, b);
    return found.length > 0;
  }
  const part = (file: string) => file === name || (file.startsWith(`${name}.`) && /^\d{3}$/.test(file.slice(name.length + 1)));
  const found = (await inDrive(job, driveFolderId(drive.folder))).filter((b) => !b.sync && b.files.every((f) => part(f.name)));
  for (const b of found) for (const f of b.files) await remove(job, f.id);
  return found.length > 0;
}

export async function removeFile(id: string, entry: LogEntry, name: string, before?: (job: Job) => Promise<void>, held = false) { // held: by a move, which goes on
  if (!held) notCopying(id);
  if (!held && shared.active.has(id)) throw new Error("백업 중에는 백업 파일 삭제 불가");
  shared.active.add(id); // no backup of it begins meanwhile
  try {
    await stopDrill(id);
    const job = (await read()).jobs.find((j) => j.id === id);
    if (!job) throw new Error("없는 백업");
    if (job.method === "sync") throw new Error("동기화는 백업 파일 하나만 있어 삭제 불가");
    await before?.(job);
    const places = placesOf(job), locks = looksIn(await read()), isLocked = (at: string, called?: string) => !!called && !!locks(id, at, called).lock;
    if (places.some((p) => !(before && p.placeOff) && isLocked(p.id, entry.names ? entry.names[p.id] : name))) throw new Error(LOCKED);
    for (const place of places) { const called = entry.names ? entry.names[place.id] : name; if (called && !(before && place.placeOff)) await mayGo(only(job, place), called); }
    const failed: string[] = [];
    let spared = false;
    const went: Record<string, string> = {};
    let gone = 0;
    for (const [i, place] of places.entries()) {
      // Each place has a name of its own for it. An older entry only knows that of one place.
      const called = entry.names ? entry.names[place.id] : name;
      if (!called) continue;
      if (before && place.placeOff) { spared = true; continue; }
      try {
        if (!(await away(only(job, place), called))) continue;
        gone++;
        went[place.id] = called;
        await lost({ job: id, place: place.id, name: called });
        const seen = shared.probes.get(`${id} ${place.id}`)?.value;
        if (seen?.count) seen.count--; // until it is looked at again
        if (place.drive) await update((d) => {
          const s = d.state[id];
          const less = (of?: { count?: number }) => { if (of?.count) of.count--; };
          less(s?.saved?.[place.id]);
          if (!i) less(s);
        });
      } catch (e) {
        console.error("backup file not removed", id, place.id, e);
        failed.push(`${isMany(job) ? `${titleOf(job, place.id)} ` : ""}${place.drive ? cloudName(place.drive) : place.dest}: ${(e as Error).message}`);
      }
    }
    // The log goes on telling of the backup as long as it is somewhere, but not of the places it is gone from.
    if (gone && (failed.length || spared || !entry.message)) await forgetAt(id, went);
    if (failed.length) throw new Error(`백업 파일 삭제 실패. ${failed.join(". ")}`);
    if (before && !gone) throw new Error("없는 백업 파일");
    if (!spared && entry.message) await forgetFile(id, entry.message);
    await update((d) => addAct(d, job, gone ? `백업 파일 삭제 ${name}` : `백업 파일이 저장 위치에 없어 목록에서만 삭제 ${name}`));
  } finally {
    if (!held) shared.active.delete(id);
    for (const [key, seen] of shared.probes) if (key.startsWith(`${id} `)) {
      // Detach an in-flight count taken before the deletion.
      shared.probes.set(key, { ...seen, busy: false, at: 0 });
    }
    lookAgain();
    shared.changed?.();
  }
}
