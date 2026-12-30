import { log } from "./log";
import fs from "node:fs/promises";
import path from "node:path";
import { always, count, isCancel, remark, stopped } from "./cancel";
import { exec, NoSpace } from "./exec";
import { onlyParts, partsOf, tellParts } from "./extra";
import { giteaOff, hash, serviceState, startService, stopService } from "./gitea";
import { isRoot, windows } from "./platform";
import { WAYS } from "./databases";
import { fillContainer, fillJenkins } from "./containers";
import { isDatabase, viaOf } from "./held";
import { fillTeamcity } from "./teamcity";
import { answers, waitForAnswer } from "./perforce";
import { backupGitlab, dumpForgejo, lookPower, REMOTE, remoteAnswers, startRemote, stopRemote } from "./remote";
import { additive, COMMON, copy, STRICT } from "./robocopy";
import { type names, namesOf } from "./sync";
import { readZip } from "./zip";
import type { Job, RunState, StepId } from "./types";

// What the ways of saving have in common: a server is switched off and on again, and a folder or a file is filled with what it needs.
export type Phase = (step: StepId) => Promise<void>;
export type Mark = (stoppedService?: string) => Promise<void>; // remembers that a service (or the server elsewhere, see REMOTE) is off, in case this program is closed meanwhile
export type Done = { message: string; size?: number; count?: number; same?: RunState["same"]; names?: Record<string, string> };

export const ranOut = (e: unknown) =>
  e instanceof NoSpace || (e as NodeJS.ErrnoException).code === "ENOSPC" || /disk is full/i.test((e as Error).message);

type Power = { name: string; look: () => Promise<unknown>; stop: () => Promise<void>; start: () => Promise<void>; answer?: () => Promise<unknown> };

// Does `work` with a server off. Nothing may keep it from being switched on again, a cancel included.
async function turnedOff({ name, look, stop, start, answer }: Power, phase: Phase, mark: Mark, work: () => Promise<void>) {
  await phase("off");
  await look();
  await mark(name);
  try {
    log(`switching off "${name}"`);
    await stop();
    log(`"${name}" is off`);
    await work();
  } catch (e) {
    stopped();
    throw e;
  } finally {
    await always(async () => {
      await phase("on").catch(console.error);
      await start();
      log(`"${name}" is on again`);
      await mark(undefined).catch(console.error);
    }).catch((e) => {
      stopped("on");
      throw e;
    });
  }
  if (!answer) return;
  await phase("answer");
  await answer();
}

export function whileOff(job: Job, phase: Phase, mark: Mark, work: () => Promise<void>) {
  const service = job.service!;
  return turnedOff({
    name: service,
    look: () => serviceState(service),
    stop: async () => {
      await stopService(service);
      if (await answers(job.address)) throw new Error(`"${service}" 서비스를 껐는데도 퍼포스가 응답함. 서비스 이름 또는 서버 주소 문제`);
    },
    start: () => startService(service),
    answer: () => waitForAnswer(job.address),
  }, phase, mark, work);
}

// SVN without a server, only used as a folder, has nothing to switch off.
export const svnOff = (job: Job, phase: Phase, mark: Mark) => (work: () => Promise<void>) => (job.service
  ? turnedOff({ name: job.service, look: () => serviceState(job.service!), stop: () => stopService(job.service!), start: () => startService(job.service!) }, phase, mark, work)
  : work());

const remoteOff = (job: Job, phase: Phase, mark: Mark) => (work: () => Promise<void>) =>
  turnedOff({ name: REMOTE, look: () => lookPower(job), stop: () => stopRemote(job), start: () => startRemote(job), answer: () => remoteAnswers(job) }, phase, mark, work);

// Several containers, switched on again the other way round. Their names are remembered with the mark.
const containersOff = (job: Job, names: string[], phase: Phase, mark: Mark) => (work: () => Promise<void>) => {
  const all = names.map((container) => ({ ...job, container }));
  return turnedOff({
    name: [REMOTE, ...names].join(" "), look: () => lookPower(job),
    stop: async () => { for (const one of all) await stopRemote(one); },
    start: () => startContainers(job, names),
    answer: async () => { for (const one of all) await remoteAnswers(one); },
  }, phase, mark, work);
};
export async function startContainers(job: Job, names: string[]) {
  let problem: unknown;
  for (const container of [...names].reverse()) await startRemote({ ...job, container }).catch((e) => { problem ??= e; });
  if (problem) throw problem;
}

// The whole folder of a server as it is on the disk. Most of it is copied with the server still on, so that it is off only briefly;
// what changes all the time waits for the second round. That one looks at the exact times, so that nothing that changed just before is missed.
const LIVE = {
  perforce: { files: ["db.*", "journal", "log", "monfile.mem", "p4diag_log*"], folders: ["server.locks"] },
  gitea: { files: ["*.db", "*.db-wal", "*.db-shm", "*.db-journal", "*.log"], folders: ["data/queues", "data/sessions", "data/indexers", "data/tmp"] },
};

// Started as root, p4d can leave files behind that the server itself may no longer open.
async function giveBack(root: string) {
  if (windows || !isRoot()) return;
  const { uid, gid } = await fs.stat(path.join(root, "db.user"));
  for (const e of await fs.readdir(root, { withFileTypes: true, recursive: false })) {
    const at = path.join(root, e.name);
    if ((e.isFile() || e.name === "server.locks") && (await fs.lstat(at)).uid === 0) await fs.chown(at, uid, gid);
  }
}

// The server is off while the database and the last files are saved, so the two always belong together.
export async function fillPerforce(job: Job, work: string, phase: Phase, mark: Mark) {
  const p4d = job.program;
  // An older backup that is being updated can be the whole folder: its database and the rest must not stay beside the checkpoint.
  for (const name of await fs.readdir(work)) if (name !== "files") await fs.rm(path.join(work, name), { recursive: true, force: true, maxRetries: 3 });
  const copyFiles = async (ahead = false) => {
    const live = (await fs.readdir(job.source, { withFileTypes: true }))
      .filter((e) => e.isFile() && /^(db\.|journal|log$|monfile\.mem$|p4diag_log)/i.test(e.name))
      .map((e) => path.join(job.source, e.name));
    await copy(job, job.source, path.join(work, "files"), live, [path.join(job.source, "server.locks")], COMMON, ahead);
  };
  const checkpoint = path.join(work, "checkpoint.gz");
  // Most of the work with the server still on, so that it is off only briefly. A file in use is copied later.
  await phase("pre");
  await copyFiles(true).catch((e) => {
    if (isCancel(e) || ranOut(e)) throw e;
  });
  await whileOff(job, phase, mark, async () => {
    await phase("checkpoint");
    const dump = await exec(p4d, ["-r", job.source, "-z", "-jd", checkpoint]);
    await giveBack(job.source);
    if (dump.code !== 0) throw new Error(`체크포인트를 만들지 못함: ${dump.output.slice(0, 200)}`);
    await phase("copy");
    await copyFiles();
  });
  await phase("verify");
  if ((await exec(p4d, ["-r", job.source, "-z", "-jv", checkpoint])).code !== 0) throw new Error("만든 체크포인트가 올바르지 않음");
}

// `sync` takes away what is gone by itself. It hears what there was while the server was off.
export async function fillServer(job: Job, work: string, phase: Phase, mark: Mark, sync?: (original: Awaited<ReturnType<typeof names>>) => Promise<void>) {
  const how = (flags: string[]) => (sync ? additive(flags) : flags);
  const { files, folders } = LIVE[job.type as keyof typeof LIVE];
  await phase("pre");
  const parts = partsOf(job);
  if (!sync) await onlyParts(work, parts);
  for (const { from, as } of parts) await copy(job, from, path.join(work, as), files, folders.map((f) => path.join(job.source, ...f.split("/"))), how(COMMON), true).catch((e) => {
    if (isCancel(e) || ranOut(e)) throw e;
  });
  await (job.type === "gitea" ? giteaOff : whileOff)(job, phase, mark, async () => {
    await phase("copy");
    if (sync) await sync(await namesOf(parts));
    for (const { from, as } of parts) await copy(job, from, path.join(work, as), [], [], how(STRICT));
    await tellParts(work, parts);
  });
}

export async function fillForgejo(job: Job, zip: string, phase: Phase, mark: Mark) {
  await remoteOff(job, phase, mark)(async () => {
    await phase("dump");
    await dumpForgejo(job, zip);
  });
  await phase("verify");
  await readZip(zip, { needs: ["app.ini", "forgejo-db.sql"] });
}

export async function fillGitlab(job: Job, folder: string, phase: Phase, mark: Mark) {
  const name = zipStamp();
  const backup = path.join(folder, `${name}_gitlab_backup.tar`);
  const original = await backupGitlab(job, job.id, name, { backup, config: path.join(folder, "etc-gitlab.tar") }, phase, always, remoteOff(job, phase, mark));
  const { size } = await fs.stat(backup);
  let done = 0;
  if (original !== (await hash(backup, undefined, (bytes) => count((done += bytes), size)))) throw new Error("가져온 파일이 원본과 다름");
}

// Databases, containers and Jenkins.
export async function fillHeld(job: Job, folder: string, phase: Phase, mark: Mark): Promise<void> {
  const id = job.id.replaceAll("-", "").slice(0, 8);
  if (isDatabase(job.type)) return remark(await WAYS[job.type].save(job, { dir: folder, phase, id }));
  if (job.type === "docker") return fillContainer(job, folder, id, phase, (names) => containersOff(job, names, phase, mark));
  const off = viaOf(job) !== "local" ? remoteOff(job, phase, mark) : (work: () => Promise<void>) =>
    turnedOff({ name: job.service!, look: () => serviceState(job.service!), stop: () => stopService(job.service!), start: () => startService(job.service!) }, phase, mark, work);
  return (job.type === "teamcity" ? fillTeamcity : fillJenkins)(job, folder, phase, off);
}

export function stamp() {
  const parts = new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeStyle: "medium" }).format(new Date());
  return parts.replace(" ", "_").replaceAll(":", "");
}

export const zipStamp = () => stamp().replaceAll("-", "").replace("_", "-");
