import { FIXED } from "./fixed";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { createGzip } from "node:zlib";
import { count } from "./cancel";
import { exec, stream } from "./exec";
import { exe } from "./platform";
import type { Job, StepId } from "./types";

const DEEP = FIXED.svnDeep; // repositories can be grouped in folders

export const isRepo = (dir: string) => existsSync(path.join(dir, "format")) && existsSync(path.join(dir, "db", "format"));

export function checkSvn(job: Job) {
  if (!existsSync(job.program)) throw new Error(`${exe("svnadmin")}가 없음: ${job.program}`);
}

type Found = { repos: string[]; files: string[] }; // paths inside the folder; files: what lies beside the repositories, such as users and rights

// The folder can be one repository (then its path is ""), or hold many.
export async function findRepos(root: string): Promise<Found> {
  if (isRepo(root)) return { repos: [""], files: [] };
  const found: Found = { repos: [], files: [] };
  const look = async (inside: string, deep: number) => {
    for (const e of await fs.readdir(path.join(root, inside), { withFileTypes: true })) {
      const name = path.join(inside, e.name);
      if (e.isFile()) found.files.push(name);
      else if (!e.isDirectory()) continue;
      else if (isRepo(path.join(root, name))) found.repos.push(name);
      else if (deep < DEEP) await look(name, deep + 1);
    }
  };
  await look("", 1);
  return found;
}

async function sources(root: string) {
  const { repos, files } = await findRepos(root);
  if (!repos.length) throw new Error("원본 폴더에 SVN 저장소가 없음");
  // One repository on its own keeps its name.
  return { files, repos: repos.map((name) => ({ from: path.join(root, name), name: name || path.basename(root) })) };
}

async function copyFiles(root: string, files: string[], work: string) {
  for (const name of files) {
    await fs.mkdir(path.dirname(path.join(work, name)), { recursive: true });
    await fs.rm(path.join(work, name), { force: true });
    await fs.copyFile(path.join(root, name), path.join(work, name));
  }
}

type Drop = (name: string, must?: boolean) => Promise<void>;

// Removes from an older backup that is being updated what is not a repository that still exists.
async function prune(work: string, keep: string[], drop: Drop, inside = "") {
  for (const e of await fs.readdir(path.join(work, inside), { withFileTypes: true })) {
    const name = path.join(inside, e.name);
    if (keep.includes(name)) continue;
    if (e.isDirectory() && keep.some((k) => k.startsWith(name + path.sep))) await prune(work, keep, drop, name);
    else await drop(name);
  }
}

type Phase = (step: StepId) => Promise<void>;

// SVN's own way to copy a repository. Into an older copy only what is new is copied.
type Off = (work: () => Promise<void>) => Promise<void>; // does it with the server switched off

export async function hotcopy(svnadmin: string, root: string, work: string, phase: Phase, off: Off, drop: Drop = (name) => fs.rm(path.join(work, name), { recursive: true, force: true, maxRetries: 3 })) {
  const { repos, files } = await sources(root);
  await prune(work, [...repos.map((r) => r.name), ...files], drop);
  await off(async () => {
    await phase("copy");
    for (const [i, { from, name }] of repos.entries()) {
      count(i, repos.length, "repos");
      const to = path.join(work, name);
      await fs.mkdir(path.dirname(to), { recursive: true });
      if (existsSync(to) && (await exec(svnadmin, ["hotcopy", "-q", "--incremental", from, to])).code !== 0) await drop(name, true); // another repository by the same name, or one cut off
      if (!existsSync(to)) {
        const { code, output } = await exec(svnadmin, ["hotcopy", "-q", from, to]);
        if (code !== 0) throw new Error(`"${name}" 저장소를 복사하지 못함. ${output.slice(-300)}`);
      }
    }
    await copyFiles(root, files, work);
  });
  await phase("verify");
  for (const [i, { name }] of repos.entries()) {
    count(i, repos.length, "repos");
    const { code, output } = await exec(svnadmin, ["verify", "-q", path.join(work, name)]);
    if (code !== 0) throw new Error(`복사한 "${name}" 저장소가 올바르지 않음. ${output.slice(-300)}`);
  }
}

// Every revision in one file for each repository, which any version of SVN can load. The settings and scripts of a repository are not in it, so they go beside it.
export async function dump(svnadmin: string, root: string, work: string, phase: Phase, off: Off) {
  const { repos, files } = await sources(root);
  await off(async () => {
    await phase("dump");
    for (const [i, { from, name }] of repos.entries()) {
      count(i, repos.length, "repos");
      const to = path.join(work, name);
      await fs.mkdir(path.dirname(to), { recursive: true });
      const { code, output } = await stream(svnadmin, ["dump", "-q", from], `${to}.svndump.gz`, createGzip({ level: 1 }));
      if (code !== 0) throw new Error(`"${name}" 저장소를 덤프하지 못함. ${output.slice(-300)}`);
      for (const part of ["conf", "hooks"]) {
        if (existsSync(path.join(from, part))) await fs.cp(path.join(from, part), path.join(`${to}.settings`, part), { recursive: true });
      }
    }
    await copyFiles(root, files, work);
  });
}
