import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { wholeOf } from "./chain-read";
import { type Located, locate } from "./download";
import { inWsl } from "./docker";
import { FIXED } from "./fixed";
import { only, placesOf } from "./places";
import { system, windows } from "./platform";
import { fileOf, gb } from "./steps";
import type { Job, LogEntry } from "./types";
import { sizeInZip } from "./zip";

// Whether Docker has room for a restore test, looked at before anything is downloaded or begun.
// What cannot be found out keeps nobody from a test: it is looked at once more in the container, see install() of drill-box.ts.

// A program comes packed, and nothing tells how big it is unpacked. Docker on Windows took 3.6 times the download for Gitea and 3.3 times for Perforce, as it keeps the packed one too.
const UNPACKS = 4;
// room: what the backup takes in there; pull: what is downloaded before, none of what is there already.
export const needIn = (room: number, pull = 0) => Math.ceil(room * (1 + FIXED.spare)) + pull * UNPACKS;
export const tooFull = (need: number, free: number) => `도커의 빈 용량이 모자람. 약 ${gb(need)} 필요, 남은 용량 ${gb(free)}`;

// How big a backup is once it is unpacked, where that can be read without unpacking or downloading it.
export async function unpackedOf(job: Job, kept: Located): Promise<number | undefined> {
  const found = await wholeOf(job, kept), bits = found.files.flatMap(({ bit }) => bit ?? []);
  if (found.folder) return bits.reduce((n, { size }) => n + size, 0);
  return bits.length === 1 && bits[0].at ? (await sizeInZip(bits[0].at)).size : undefined;
}
// The same for one that only the history tells of, as long as it lies on a disk.
export async function unpackedIn(job: Job, entry: LogEntry): Promise<number | undefined> {
  for (const place of placesOf(job)) {
    const name = entry.names?.[place.id] ?? fileOf(entry.message);
    if (place.drive || !name) continue;
    try {
      const its = only(job, place), found = await locate(its, name);
      const size = found && await unpackedOf(its, found);
      if (size) return size;
    } catch { /* it is not there right now */ }
  }
}

const freeAt = (at: string) => fs.statfs(at).then((s) => s.bavail * s.bsize, () => undefined);

// The file that is the disk of Docker Desktop. It grows on a drive of this PC, and Docker itself only sees how big it may get, which can be far more than that drive has left.
const DISKS = ["docker_data.vhdx", "dockerdesktop.vhdx", "ext4.vhdx"]; // the first of them that is there holds the data
async function disksIn(dir: string, deep = 4): Promise<string[]> {
  const all = await fs.readdir(dir, { withFileTypes: true }).catch(() => []), found: string[] = [];
  for (const one of all) {
    if (one.isFile() && DISKS.includes(one.name.toLowerCase())) found.push(path.join(dir, one.name));
    else if (one.isDirectory() && deep > 1) found.push(...await disksIn(path.join(dir, one.name), deep - 1));
  }
  return found;
}
async function diskUnder(dir: string) {
  const all = await disksIn(dir);
  return DISKS.map((name) => all.find((at) => path.basename(at).toLowerCase() === name)).find(Boolean);
}
// Where somebody moved it to, as the settings of Docker Desktop tell. Their names changed from version to version.
async function movedTo(home: string): Promise<string[]> {
  for (const name of ["settings-store.json", "settings.json"]) {
    const text = await fs.readFile(path.join(home, "AppData", "Roaming", "Docker", name), "utf8").catch(() => "");
    try { return Object.entries(JSON.parse(text) as object).flatMap(([key, at]) => (/^(customWslDistroDir|dataFolder)$/i.test(key) && typeof at === "string" && path.isAbsolute(at) ? [at] : [])); } catch { /* the other one */ }
  }
  return [];
}
// homes: of everybody here. Started with the computer, this program is none of them. Two that lie on different drives: which one is used is not known.
export async function desktopDisk(homes: string[], shared = path.join(process.env.ProgramData ?? "C:\\ProgramData", "DockerDesktop")): Promise<string | undefined> {
  const found = new Set<string>();
  for (const home of homes) {
    const moved = await movedTo(home), usual = path.join(home, "AppData", "Local", "Docker", "wsl");
    let its: string | undefined;
    for (const dir of [...moved, usual]) if ((its = await diskUnder(dir))) break;
    if (its) found.add(its);
  }
  if (!found.size && shared) { const its = await diskUnder(shared); if (its) found.add(its); }
  const all = [...found];
  return new Set(all.map((at) => path.parse(at).root.toLowerCase())).size === 1 ? all[0] : undefined;
}
async function diskHere(): Promise<string | undefined> {
  if (!windows) return path.join(os.homedir(), "Library", "Containers", "com.docker.docker", "Data", "vms", "0", "data", "Docker.raw");
  const own = os.homedir(), users = path.join(process.env.SystemDrive ?? "C:", path.sep, "Users");
  return await desktopDisk([own], "") ?? desktopDisk((await fs.readdir(users).catch(() => [])).map((who) => path.join(users, who)));
}

// What the file can still take: what is empty in it, and what its drive has left. used: what Docker has in it.
export async function roomOf(disk: string, used: number): Promise<number | undefined> {
  const [its, free] = await Promise.all([fs.stat(disk).catch(() => null), freeAt(path.dirname(disk))]);
  return its && free !== undefined ? free + Math.max(0, its.blocks * 512 - used) : undefined;
}
// root: where Docker keeps everything, when that is a folder of this PC; used: how much it has there. None: it cannot be found out.
export async function hostRoom({ root, used }: { root: () => Promise<string | undefined>; used: () => Promise<number | undefined> }): Promise<number | undefined> {
  const { DOCKER_HOST: host } = process.env;
  if (host && !/^(unix|npipe):/.test(host)) return undefined; // it is on another computer
  if (system === "linux") { const at = await root(); return at ? freeAt(at) : undefined; }
  if (windows && inWsl()) return undefined;
  const disk = await diskHere(), its = disk && await fs.stat(disk).catch(() => null);
  if (!disk || !its) return undefined;
  const has = await used();
  return has === undefined ? undefined : roomOf(disk, has);
}