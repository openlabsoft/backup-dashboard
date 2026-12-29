import { createReadStream, createWriteStream, type Stats } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Cancelled, check, count, signal, sleep } from "./cancel";
import { NoSpace } from "./exec";
import { fold, isRoot } from "./platform";

// Copies a folder on Linux and the Mac, where there is no robocopy. Understands the few words of robocopy that this program uses:
// /MIR takes away what is no longer in the original, /FFT overlooks two seconds of difference. Links stay links.
const BIG = 64 * 1024 * 1024; // from here on it is copied piece by piece, so that it can be watched and stopped
const AT_ONCE = 8;
const TRIES = 3;

type Way = { how: string[]; skipFiles: string[]; skipFolders: string[]; list?: boolean; seen?: (bytes: number) => void };
export type Told = { copied: number; bytes: number; extra: number };

// A full path, a name, or a name with * in it.
function matcher(list: string[]) {
  const full = new Set(list.filter((one) => path.isAbsolute(one)).map((one) => one.toLowerCase()));
  const names = list.filter((one) => !path.isAbsolute(one)).map((one) => new RegExp(`^${one.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`, "i"));
  return (at: string) => full.has(at.toLowerCase()) || names.some((name) => name.test(path.basename(at)));
}

const wait = (code?: string) => code === "EBUSY" || code === "EAGAIN" || code === "ETXTBSY" || code === "EIO" || code === "ESTALE";

async function copyFile(from: string, to: string, now: Stats) {
  if (now.size < BIG) await fs.copyFile(from, to);
  else {
    const stop = signal();
    await pipeline(createReadStream(from, { highWaterMark: 1024 * 1024 }), createWriteStream(to), ...(stop ? [{ signal: stop }] : []));
  }
  await keepOwner(to, now);
  await fs.utimes(to, now.atime, now.mtime);
}

// Whose it is can only be kept by root, and not on every disk.
async function keepOwner(to: string, now: Stats) {
  if (isRoot()) await fs.chown(to, now.uid, now.gid).catch(() => {});
  await fs.chmod(to, now.mode & 0o7777).catch(() => {});
}

export async function copyTree(from: string, to: string, { how, skipFiles, skipFolders, list, seen }: Way): Promise<Told> {
  const mirror = how.includes("/MIR");
  const slack = how.includes("/FFT") ? 2000 : 1;
  const [leaveFile, leaveFolder] = [matcher(skipFiles), matcher(skipFolders)];
  const told: Told = { copied: 0, bytes: 0, extra: 0 };
  const wrong: string[] = [];
  const work: (() => Promise<void>)[] = [];
  const flush = async () => {
    const todo = work.splice(0);
    await Promise.all(Array.from({ length: AT_ONCE }, async () => { for (let one = todo.shift(); one; one = todo.shift()) await one(); }));
  };
  const remove = (at: string) => fs.rm(at, { recursive: true, force: true, maxRetries: 3 });

  // Again when something else holds it; a file that is gone by now is none.
  const attempt = async (at: string, target: string, job: () => Promise<void>) => {
    for (let n = 1; ; n++) {
      check();
      try {
        return await job();
      } catch (e) {
        const { code } = e as NodeJS.ErrnoException;
        if (e instanceof Cancelled || signal()?.aborted) throw new Cancelled();
        if (code === "ENOSPC" || code === "EDQUOT") throw new NoSpace("저장할 위치의 용량이 모자랍니다.");
        if (code === "ENOENT" && !(await fs.lstat(at).catch(() => null))) return;
        if (n < TRIES && (code === "EACCES" || code === "EPERM")) await fs.rm(target, { force: true }).catch(() => {}); // an older copy that may not be written to
        else if (n < TRIES && wait(code)) await sleep(2000);
        else return void wrong.push(`${at} (${code ?? (e as Error).message})`);
      }
    }
  };

  const folders: [from: string, to: string][] = [[from, to]];
  while (folders.length) {
    check();
    const [here, there] = folders.pop()!;
    let entries;
    try {
      entries = await fs.readdir(here, { withFileTypes: true });
    } catch (e) {
      const { code } = e as NodeJS.ErrnoException;
      if (code === "ENOENT" && here !== from) continue;
      wrong.push(`${here} (${code})`);
      continue;
    }
    const old = new Map((await fs.readdir(there, { withFileTypes: true }).catch(() => [])).map((e) => [fold(e.name), e]));
    if (!list) await fs.mkdir(there, { recursive: true }).catch((e: NodeJS.ErrnoException) => {
      if (e.code === "ENOSPC" || e.code === "EDQUOT") throw new NoSpace("저장할 위치의 용량이 모자랍니다.");
      throw new Error(`복사하지 못한 파일이 있습니다. ${there} (${e.code})`);
    });
    if (!list && here !== from) await fs.stat(here).then((now) => keepOwner(there, { ...now, mode: now.mode | 0o700 } as Stats), () => {});
    for (const e of entries) {
      const at = path.join(here, e.name), target = path.join(there, e.name);
      const before = old.get(fold(e.name));
      old.delete(fold(e.name));
      if (e.isDirectory()) {
        if (leaveFolder(at)) continue;
        if (before && !before.isDirectory()) {
          told.extra++;
          if (!list) await remove(target);
        }
        if (!before) told.copied++;
        folders.push([at, target]);
        continue;
      }
      if (leaveFile(at) || !(e.isFile() || e.isSymbolicLink())) continue; // a socket or a pipe holds nothing
      if (before && (before.isDirectory() || before.isSymbolicLink() !== e.isSymbolicLink())) {
        told.extra++;
        if (!list) await remove(target);
      }
      work.push(() => attempt(at, target, async () => {
        if (e.isSymbolicLink()) {
          const leads = await fs.readlink(at);
          if ((await fs.readlink(target).catch(() => null)) === leads) return;
          told.copied++;
          if (list) return;
          await fs.rm(target, { force: true });
          return fs.symlink(leads, target);
        }
        const now = await fs.stat(at);
        const last = await fs.lstat(target).catch(() => null);
        if (last?.isFile() && last.size === now.size && Math.abs(last.mtimeMs - now.mtimeMs) <= slack) return;
        if (!list) await copyFile(at, target, now);
        told.copied++;
        told.bytes += now.size;
        seen?.(told.bytes);
      }));
      if (work.length >= 256) await flush();
    }
    await flush();
    for (const [, gone] of old) {
      const target = path.join(there, gone.name);
      if (gone.isDirectory() ? leaveFolder(path.join(here, gone.name)) : leaveFile(path.join(here, gone.name))) continue;
      told.extra++;
      if (mirror && !list) await remove(target);
    }
  }
  if (wrong.length) throw new Error(`복사하지 못한 파일이 있습니다. ${wrong.slice(0, 2).join(" / ")}`);
  return told;
}

// The same as copy() in robocopy.ts, with its answer: 1 when something was copied.
export async function copyFolder(from: string, to: string, skipFiles: string[], skipFolders: string[], how: string[], ahead: boolean) {
  const way = { how, skipFiles, skipFolders };
  const total = ahead ? (await copyTree(from, to, { ...way, list: true })).bytes || undefined : undefined;
  const { copied, extra } = await copyTree(from, to, { ...way, seen: (bytes) => count(bytes, total) });
  return (copied ? 1 : 0) | (extra ? 2 : 0);
}
