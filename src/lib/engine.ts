import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { always, Cancelled, check, commit, count, enter, isCancel, newRun, sleep, stopped, within } from "./cancel";
import { intactBucket, saveZipToBucket, testBucket } from "./bucket";
import { saveFolderToBucket } from "./bucket-folder";
import { checkDrive, intact, saveToDrive } from "./drive";
import { saveFolderToDrive } from "./drive-folder";
import { exec, NoSpace } from "./exec";
import { backupGitea, byItself, checkInside, checkSettings, giteaOff, copyChecked, hash, inTemp, serviceState, startService, stopService } from "./gitea";
import { connection } from "./google";
import { keepKakao, tell } from "./notify";
import { answers, checkPerforce, waitForAnswer } from "./perforce";
import { rehearse } from "./rehearse";
import { backupGitlab, dumpForgejo } from "./remote";
import { folderSize, judge, MARKER, probe, QUEUED } from "./status";
import { addAct, addLog, dataDir, emptyTrash, read, shared, tidyActs, update } from "./store";
import { cloudName, needsTemp, stepEntry, steps, stepText } from "./steps";
import { dump, findRepos, hotcopy } from "./svn";
import { clear, dropper, MIRROR, names, tidy } from "./sync";
import { isRemote } from "./validate";
import { fingerprint, left, readZip, zipFolder } from "./zip";
import type { Act, Job, JobView, RunState, LogEntry, StepId, Trial } from "./types";

const DAY = 24 * 60 * 60 * 1000;
const RETRY = 60 * 60 * 1000; // after a failure, try again an hour later
const QUIET = Number(process.env.BACKUP_QUIET_MS ?? 60 * 1000); // no backup this soon after the dashboard came on: the servers and the network may still be starting
const TICK = Number(process.env.BACKUP_TICK_MS) || 60000;
const CHECKPOINT_LIMIT = 2 * 60 * 60 * 1000; // one that hangs must not keep Perforce off
const WORK = "_updating";
const WORK_ZIP = "_updating.zip"; // Gitea: the copy that is not checked yet
const SNAPSHOT = /^(\d{4}-\d\d-\d\d_\d{6}|[^\\/:*?"<>|]+-\d{8}-\d{6}\.zip)$/;
// Oldest first by the time in the name: the start of a Gitea file name can change between backups.
const madeAt = (name: string) => (name.match(/\d{8}-\d{6}(?=\.zip$)/)?.[0] ?? name).replace(/\D/g, "");

type Phase = (step: StepId) => Promise<void>;
type Mark = (stoppedService?: string) => Promise<void>; // remembers that a service is off, in case this program is closed meanwhile
const UNCHANGED = "바뀐 파일이 없어 새로 저장하지 않았습니다.";

type Marker = { jobId: string; type: string; source: string; snapshots: string[]; synced?: boolean; print?: string; of?: string }; // synced: there is a finished one that is kept equal; print: what the folder looked like for the backup named in `of`

const ranOut = (e: unknown) =>
  e instanceof NoSpace || (e as NodeJS.ErrnoException).code === "ENOSPC" || /disk is full/i.test((e as Error).message);

const STRICT = ["/MIR", "/XJ", "/NP", "/NDL", "/NFL"];
const COMMON = [...STRICT, "/FFT"]; // two seconds of difference are none: some disks do not know better

const additive = (how: string[]) => how.map((one) => (one === "/MIR" ? "/E" : one)); // leaves alone what is no longer in the original

// Follows what robocopy writes: a line with its size for every file, and what went wrong. Such a log can be long, so it is never read as a whole.
function logReader(log: string, seen: (bytes: number) => void) {
  const wrong = { full: false, lines: [] as string[] };
  let at = 0, bytes = 0, rest = "";
  let busy = Promise.resolve();
  const more = async () => {
    const file = await fs.open(log).catch(() => null); // not there yet
    if (!file) return;
    try {
      const part = Buffer.alloc(1024 * 1024);
      for (;;) {
        const { bytesRead } = await file.read(part, 0, part.length, at);
        const whole = bytesRead - (bytesRead % 2);
        if (!whole) break;
        at += whole;
        const lines = (rest + part.toString("utf16le", 0, whole)).split(/\r?\n|\r/);
        rest = lines.pop()!;
        for (const line of lines) {
          if (/\(0x[0-9A-F]{8}\)/i.test(line)) {
            wrong.full ||= /\(0x00000070\)/.test(line);
            if (wrong.lines.length < 2) wrong.lines.push(line);
          } else bytes += Number(line.match(/^\t[^\t*]*\t+ *(\d+)\t/)?.[1] ?? 0);
        }
      }
      seen(bytes);
    } finally {
      await file.close();
    }
  };
  const read = () => (busy = busy.then(more).catch((e) => console.error("log not read", e)));
  return { read, end: async () => { await read(); return wrong; } };
}

// robocopy exit codes: 0-7 = success, 8 or more = some files were not copied.
// `ahead`: looks first how much there is to copy, for the page. Not while a server is off, where that would only take time.
async function copy(job: Job, from: string, to: string, skipFiles: string[] = [], skipFolders: string[] = [], how = COMMON, ahead = false) {
  const logDir = path.join(dataDir, "logs");
  await fs.mkdir(logDir, { recursive: true });
  const log = path.join(logDir, `${job.id}.log`); // last run only
  const without = [...(skipFiles.length ? ["/XF", ...skipFiles] : []), ...(skipFolders.length ? ["/XD", ...skipFolders] : [])];
  let total: number | undefined;
  if (ahead) {
    // The third line of numbers is the bytes, and the second number there is what would be copied. The words before them depend on the language of Windows.
    const { output } = await exec("robocopy.exe", [from, to, ...how, "/L", "/BYTES", "/NJH", "/R:0", "/W:0", ...without]);
    total = Number([...output.matchAll(/:((?:\s+\d+){6})\s*$/gm)][2]?.[1].trim().split(/\s+/)[1]) || undefined;
  }
  await fs.rm(log, { force: true }).catch(() => {}); // or else the last one is read
  const reader = logReader(log, (bytes) => count(bytes, total));
  const watch = setInterval(reader.read, 1000);
  const { code } = await exec("robocopy.exe", [from, to, ...how.filter((one) => one !== "/NFL"), "/BYTES", "/R:2", "/W:5", "/MT:8", `/UNILOG:${log}`, ...without]).finally(() => clearInterval(watch));
  if (code >= 0 && code < 8) return code;
  const wrong = await reader.end();
  if (wrong.full) throw new NoSpace("저장할 위치의 용량이 모자랍니다.");
  const why = wrong.lines.map((l) => l.replace(/^[\d/ :]+/, "").trim());
  throw new Error(`복사하지 못한 파일이 있습니다. ${why.join(" / ")}`.trim());
}

const robocopySkip = (job: Job) => (job.skip ?? []).map((s) => (s.includes("\\") ? path.join(job.source, s) : s));

async function isFolder(p: string) {
  return (await fs.stat(p).catch(() => null))?.isDirectory() ?? false;
}

async function checkSource(job: Job) {
  const items = await fs.readdir(job.source).catch((e: NodeJS.ErrnoException) => {
    throw new Error(`백업할 폴더를 열 수 없습니다: ${job.source} (${e.code})`);
  });
  if (!items.length) throw new Error("백업할 폴더가 비어 있어서 멈췄습니다.");
}

async function openDest(job: Job): Promise<Marker> {
  await fs.mkdir(job.dest, { recursive: true }).catch((e: NodeJS.ErrnoException) => {
    throw new Error(`저장할 위치를 열 수 없습니다: ${job.dest} (${e.code})`);
  });
  return readDest(job);
}

// Only looks.
async function readDest(job: Job): Promise<Marker> {
  const file = path.join(job.dest, MARKER);
  const text = await fs.readFile(file, "utf8").catch((e: NodeJS.ErrnoException) => {
    if (e.code === "ENOENT") return null;
    throw e;
  });
  if (text === null) {
    if (existsSync(path.join(job.dest, WORK))) throw new Error(`저장할 위치에 ${WORK} 폴더가 이미 있습니다.`);
    if (existsSync(path.join(job.dest, MIRROR))) throw new Error(`저장할 위치에 ${MIRROR} 폴더가 이미 있습니다.`);
    if (existsSync(path.join(job.dest, WORK_ZIP))) throw new Error(`저장할 위치에 ${WORK_ZIP} 파일이 이미 있습니다.`);
    return { jobId: job.id, type: job.type, source: job.source, snapshots: [] };
  }
  const marker = JSON.parse(text) as Marker;
  if (marker.jobId !== job.id) {
    // A deleted and re-added backup may take over its own old folders, nobody else's.
    const same = marker.type === job.type && marker.source.toLowerCase() === job.source.toLowerCase();
    if (!same || (await read()).jobs.some((j) => j.id === marker.jobId)) throw new Error("저장할 위치를 다른 백업이 쓰고 있습니다.");
  }
  marker.snapshots = marker.snapshots.filter((s) => SNAPSHOT.test(s) && existsSync(path.join(job.dest, s))).sort((a, b) => (madeAt(a) < madeAt(b) ? -1 : 1));
  return { ...marker, jobId: job.id, type: job.type, source: job.source };
}

// Nothing changed since the newest backup.
const isSame = (m: Marker, print: string) => m.print === print && m.of !== undefined && m.of === m.snapshots.at(-1);

const saveMarker = (job: Job, m: Marker) => fs.writeFile(path.join(job.dest, MARKER), JSON.stringify(m, null, 2));

// Does `work` with the server off. Nothing may keep Perforce from being switched on again, a cancel included.
async function whileOff(job: Job, phase: Phase, mark: Mark, work: () => Promise<void>) {
  const service = job.service!;
  await phase("off");
  await serviceState(service);
  await mark(service);
  try {
    await stopService(service);
    if (await answers(job.address)) throw new Error(`"${service}" 서비스를 껐는데도 퍼포스가 응답합니다. 서비스 이름과 서버 주소를 확인하세요.`);
    await work();
  } catch (e) {
    stopped();
    throw e;
  } finally {
    await always(async () => {
      await phase("on").catch(console.error);
      await startService(service);
      await mark(undefined).catch(console.error);
    }).catch((e) => {
      stopped("on");
      throw e;
    });
  }
  await phase("answer");
  await waitForAnswer(job.address);
}

// The server is off while the database and the last files are saved, so the two always belong together.
async function fillPerforce(job: Job, work: string, phase: Phase, mark: Mark) {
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
    const dump = await exec(p4d, ["-r", job.source, "-z", "-jd", checkpoint], { timeout: CHECKPOINT_LIMIT });
    if (dump.code !== 0) throw new Error(`체크포인트를 만들지 못했습니다: ${dump.output.slice(0, 200)}`);
    await phase("copy");
    await copyFiles();
  });
  await phase("verify");
  if ((await exec(p4d, ["-r", job.source, "-z", "-jv", checkpoint])).code !== 0) throw new Error("만든 체크포인트가 올바르지 않습니다.");
}

// The whole folder of a server as it is on the disk. Most of it is copied with the server still on, so that it is off only briefly;
// what changes all the time waits for the second round. That one looks at the exact times, so that nothing that changed just before is missed.
const LIVE = {
  perforce: { files: ["db.*", "journal", "log", "monfile.mem", "p4diag_log*"], folders: ["server.locks"] },
  gitea: { files: ["*.db", "*.db-wal", "*.db-shm", "*.db-journal", "*.log"], folders: ["data\\queues", "data\\sessions", "data\\indexers", "data\\tmp"] },
};
// `sync` takes away what is gone by itself. It hears what there was while the server was off.
async function fillServer(job: Job, work: string, phase: Phase, mark: Mark, sync?: (original: Awaited<ReturnType<typeof names>>) => Promise<void>) {
  const how = (flags: string[]) => (sync ? additive(flags) : flags);
  const { files, folders } = LIVE[job.type as keyof typeof LIVE];
  await phase("pre");
  await copy(job, job.source, work, files, folders.map((f) => path.join(job.source, f)), how(COMMON), true).catch((e) => {
    if (isCancel(e) || ranOut(e)) throw e;
  });
  await (job.type === "gitea" ? giteaOff : whileOff)(job, phase, mark, async () => {
    await phase("copy");
    await sync?.(await names(job.source));
    await copy(job, job.source, work, [], [], how(STRICT));
  });
}

// The whole folder in one zip, as it is on the disk. A server is off until the zip is made.
async function runZip(job: Job, phase: Phase, mark: Mark): Promise<Done> {
  const marker = await openDest(job);
  const server = job.type === "perforce" || job.type === "gitea";
  let print: string | undefined;
  if (!server) {
    await phase("diff");
    print = await fingerprint(job.source, job.skip ?? []);
    if (isSame(marker, print) && marker.of?.endsWith(".zip")) return { message: UNCHANGED };
  }
  await saveMarker(job, marker);
  const work = path.join(job.dest, WORK_ZIP);
  // Left by a backup that was cut off, of this kind or of the other one.
  await fs.rm(work, { force: true });
  await fs.rm(path.join(job.dest, WORK), { recursive: true, force: true, maxRetries: 3 });
  let count = 0;
  try {
    const make = async () => {
      await phase("zip");
      count = await zipFolder(job.source, work, job.skip);
    };
    await (job.type === "perforce" ? whileOff(job, phase, mark, make) : job.type === "gitea" ? giteaOff(job, phase, mark, make) : make());
    await phase("verify");
    await readZip(work, { count });
  } catch (e) {
    await fs.rm(work, { force: true }).catch(console.error);
    throw e;
  }
  const start = job.type === "perforce" ? "perforce" : job.type === "gitea" ? job.prefix ?? "gitea" : path.win32.basename(job.source) || "folder"; // a whole drive has no name
  return keepZip(job, marker, work, start, phase, print);
}

function stamp() {
  const parts = new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeStyle: "medium" }).format(new Date());
  return parts.replace(" ", "_").replaceAll(":", "");
}

const zipStamp = () => stamp().replaceAll("-", "").replace("_", "-");

// Only files this program made and listed in the marker are ever removed.
async function removeOld(job: Job, marker: Marker, phase: Phase) {
  await phase("old");
  while (marker.snapshots.length > job.keep) {
    await fs.rm(path.join(job.dest, marker.snapshots.shift()!), { recursive: true, force: true, maxRetries: 3 });
    await saveMarker(job, marker);
  }
}

// Gives the finished zip its name, then removes what is over the number to keep.
async function keepZip(job: Job, marker: Marker, work: string, start: string, phase: Phase, print?: string): Promise<Done> {
  const fresh = () => `${start}-${zipStamp()}.zip`;
  let name = fresh();
  // Two small backups can finish within the same second.
  while (existsSync(path.join(job.dest, name))) {
    await sleep(1000);
    name = fresh();
  }
  commit();
  await fs.rename(work, path.join(job.dest, name));
  marker.snapshots.push(name);
  Object.assign(marker, { print, of: print && name });
  await saveMarker(job, marker);
  await removeOld(job, marker, phase);
  return { message: `${name} 파일로 저장했습니다.`, size: (await fs.stat(path.join(job.dest, name))).size };
}

// The same for a finished folder.
async function keepFolder(job: Job, marker: Marker, work: string, phase: Phase, print?: string): Promise<Done> {
  let name = stamp();
  // Two small backups can finish within the same second.
  while (existsSync(path.join(job.dest, name))) {
    await sleep(1000);
    name = stamp();
  }
  commit();
  await fs.rename(work, path.join(job.dest, name));
  marker.snapshots.push(name);
  Object.assign(marker, { print, of: print && name });
  await saveMarker(job, marker);
  await removeOld(job, marker, phase);
  await phase("size");
  // Only for display: the backup is already complete.
  const size = await folderSize(path.join(job.dest, name)).catch(() => undefined);
  return { message: `${name} 폴더에 저장했습니다.`, size };
}

// The one folder that is kept equal to the original. What is gone from there leaves last, when everything else has arrived.
async function runSync(job: Job, phase: Phase, mark: Mark): Promise<Done> {
  const marker = await openDest(job);
  const mirror = path.join(job.dest, MIRROR);
  let print: string | undefined;
  if (job.type === "svn") {
    if (!existsSync(job.program)) throw new Error(`svnadmin.exe가 없습니다: ${job.program}`);
    await phase("diff");
    print = `sync ${await fingerprint(job.source, [])}`;
    if (marker.synced && marker.print === print && existsSync(mirror)) return { message: UNCHANGED };
  }
  await saveMarker(job, Object.assign(marker, { print: undefined, of: undefined }));
  await fs.mkdir(mirror, { recursive: true });
  await tidy(job).catch((e) => console.error("gone files not tidied", e));
  const drop = dropper(job, stamp());
  let gone = 0;
  let same = false;
  if (job.type === "svn") {
    await hotcopy(job.program, job.source, mirror, phase, async (name, must) => {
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
  const left = gone ? ` 원본에서 지운 ${what} ${gone.toLocaleString("ko-KR")}개${job.gone === "delete" ? "는 함께 지웠습니다." : job.gone === "keep" ? "는 남겨 두었습니다." : "는 지운 파일 폴더로 옮겼습니다."}` : "";
  return { message: `${same ? "바뀐 파일이 없습니다." : `${MIRROR} 폴더를 원본과 같게 맞췄습니다.`}${left}`, size };
}

// Starts with nothing: a new zip or folder, filled by `fill`. Nothing is left of it when that fails.
async function fromNothing(job: Job, zip: boolean, fill: (work: string) => Promise<void>) {
  const marker = await openDest(job);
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

async function fillForgejo(job: Job, zip: string, phase: Phase) {
  await phase("dump");
  await dumpForgejo(job, zip);
  await phase("verify");
  await readZip(zip, { needs: ["app.ini", "forgejo-db.sql"] });
}

async function runForgejo(job: Job, phase: Phase): Promise<Done> {
  const { marker, work } = await fromNothing(job, true, (zip) => fillForgejo(job, zip, phase));
  return keepZip(job, marker, work, "forgejo", phase);
}

async function fillGitlab(job: Job, folder: string, phase: Phase) {
  const name = zipStamp();
  const backup = path.join(folder, `${name}_gitlab_backup.tar`);
  const original = await backupGitlab(job, job.id, name, { backup, config: path.join(folder, "etc-gitlab.tar") }, phase, always);
  const { size } = await fs.stat(backup);
  let done = 0;
  if (original !== (await hash(backup, undefined, (bytes) => count((done += bytes), size)))) throw new Error("가져온 파일이 원본과 다릅니다.");
}

async function runGitlab(job: Job, phase: Phase): Promise<Done> {
  const { marker, work } = await fromNothing(job, false, (folder) => fillGitlab(job, folder, phase));
  return keepFolder(job, marker, work, phase);
}

async function runDump(job: Job, phase: Phase, print: string): Promise<Done> {
  const { marker, work } = await fromNothing(job, false, (folder) => dump(job.program, job.source, folder, phase));
  return keepFolder(job, marker, work, phase, print);
}

// Gitea's own dump, into a folder.
async function runGitea(job: Job, phase: Phase, mark: Mark): Promise<Done> {
  const marker = await openDest(job);
  await saveMarker(job, marker);
  const work = path.join(job.dest, WORK_ZIP);
  await fs.rm(work, { force: true }); // left by a backup that was cut off
  await backupGitea(job, phase, mark, (zip) => copyChecked(zip, work, phase));
  return keepZip(job, marker, work, job.prefix ?? "gitea", phase);
}

// What it is called in Google Drive: many backups can share one folder there, so each goes by its own name.
const driveName = (job: Job) => (job.type === "gitea" ? job.prefix ?? "gitea" : job.name.replace(/[\\/:*?"<>|\x00-\x1f]/g, " ").trim() || job.type);

// Everything that goes to Google Drive: as one file, or as a folder. What has to be made first is made on this PC, so that a server is not off while it is sent.
async function runDrive(job: Job, phase: Phase, mark: Mark): Promise<Done> {
  const { type, method } = job;
  if (needsTemp(job) && !job.tempDir) throw new Error("중간 저장 폴더가 비어 있습니다. 설정을 다시 저장하세요.");
  const { s3 } = job.drive!;
  const cloud = cloudName(job.drive);
  await (s3 ? testBucket(s3) : checkDrive(job));
  const sync = method === "sync";
  const { files, folder } = job.drive!;

  let print: string | undefined;
  if (type === "folder" || type === "svn") {
    if (type === "svn" && !existsSync(job.program)) throw new Error(`svnadmin.exe가 없습니다: ${job.program}`);
    await phase("same");
    print = [method, files, folder, job.gone, await fingerprint(job.source, job.skip ?? [])].join(" ");
    const { same, count } = (await read()).state[job.id] ?? {};
    // Google cannot be asked: then the backup itself says so.
    if (same?.print === print && (await (s3 ? intactBucket : intact)(job, same.set).catch((e) => { check(); return void console.error("not known whether it is still there", e); }))) return { message: "바뀐 것이 없어 새로 올리지 않았습니다.", count, same };
  }
  const known = (set: string) => (print ? { print, set } : undefined);

  const sendFolder = async (from: string, how?: Parameters<typeof saveFolderToDrive>[4]): Promise<Done> => {
    const fresh = `${driveName(job)}-${sync ? MIRROR : zipStamp()}`;
    const { note, count, size, changed, gone, set, name = fresh } = await (s3 ? saveFolderToBucket : saveFolderToDrive)(job, from, fresh, phase, how);
    const left = gone ? `, ${job.gone === "delete" ? "지운" : s3 ? "따로 옮긴" : "휴지통으로 옮긴"} 파일 ${gone.toLocaleString("ko-KR")}개` : "";
    return { message: `${name} ${sync ? "폴더를 원본과 같게 맞췄습니다." : `폴더로 ${cloud}에 저장했습니다.`} (올린 파일 ${changed.toLocaleString("ko-KR")}개${left})${note}`, size, count, same: known(set) };
  };
  const sendZip = async (zip: string): Promise<Done> => {
    const name = `${driveName(job)}-${zipStamp()}.zip`;
    const { note, count, parts, set } = s3 ? { ...(await saveZipToBucket(job, zip, name, phase)), parts: 1 } : await saveToDrive(job, zip, name, phase);
    return { message: parts > 1 ? `${name} 파일을 ${parts}개로 나눠 ${cloud}에 저장했습니다.${note}` : `${name} 파일을 ${cloud}에 저장했습니다.${note}`, size: (await fs.stat(zip)).size, count, same: known(set) };
  };

  if (type === "folder" && files) return sendFolder(job.source, { skip: job.skip, live: true });
  if (type === "gitea" && !files) return backupGitea(job, phase, mark, sendZip);
  return inTemp(job, async (own) => {
    const work = path.join(own, "files");
    if (files) {
      await fs.mkdir(work);
      let how: Parameters<typeof sendFolder>[1];
      if (type === "gitlab") await fillGitlab(job, work, phase);
      else if (type === "svn") {
        await (method === "dump" ? dump : hotcopy)(job.program, job.source, work, phase);
        // Inside a repository that is still there, a file that is gone would only be in the way.
        const repos = (await findRepos(work)).repos.map((name) => `${name.replaceAll("\\", "/")}/`);
        how = { alive: (at) => repos.some((repo) => at.startsWith(repo)) };
      } else if (method === "copy" || sync) await fillServer(job, work, phase, mark);
      else await fillPerforce(job, work, phase, mark);
      return sendFolder(work, how);
    }
    const zip = path.join(own, "backup.zip");
    if (type === "forgejo") await fillForgejo(job, zip, phase);
    else {
      let count = 0;
      const make = async () => {
        await phase("zip");
        count = await zipFolder(job.source, zip, job.skip, method === "zip");
      };
      await (type === "perforce" ? whileOff(job, phase, mark, make) : make());
      await phase("verify");
      await readZip(zip, { count });
    }
    return sendZip(zip);
  });
}

// robocopy leaves a folder that is left out alone, also when an older backup that is being updated still has it.
async function dropSkipped(work: string, skip: string[]) {
  const folders = skip.length ? [""] : [];
  while (folders.length) {
    check();
    const folder = folders.pop()!;
    for (const e of await fs.readdir(path.join(work, folder), { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const name = folder + e.name;
      if (left(skip, name)) await fs.rm(path.join(work, name), { recursive: true, force: true, maxRetries: 3 });
      else folders.push(`${name}/`);
    }
  }
}

type Done = { message: string; size?: number; count?: number; same?: RunState["same"] };

async function run(job: Job, phase: Phase): Promise<Done> {
  await phase("look");
  const remote = isRemote(job.type);
  if (!remote) await checkSource(job);
  const mark: Mark = (stoppedService) => setState(job.id, { stoppedService });
  if (job.type === "gitea") {
    checkSettings(job);
    if (!byItself(job)) await checkInside(job);
  }
  if (job.type === "perforce") await checkPerforce(job);
  if (job.drive) return runDrive(job, phase, mark);
  if (job.type === "forgejo") return runForgejo(job, phase);
  if (job.type === "gitlab") return runGitlab(job, phase);
  if (job.type === "gitea" && byItself(job)) return runGitea(job, phase, mark);
  if (job.method === "sync") return runSync(job, phase, mark);
  if (job.method === "zip") return runZip(job, phase, mark);
  const marker = await openDest(job);
  const work = path.join(job.dest, WORK);
  const unfinished = await isFolder(work);
  await fs.rm(path.join(job.dest, WORK_ZIP), { force: true }); // left by the other way of backing up
  const newest = marker.snapshots.at(-1);

  const skip = robocopySkip(job);

  if (job.type === "folder") await phase("diff");
  if (job.type === "folder" && newest && !newest.endsWith(".zip") && !unfinished) {
    const { code } = await exec("robocopy.exe", [job.source, path.join(job.dest, newest), ...COMMON, "/L", "/R:0", "/W:0", "/NJH", "/NJS", ...(skip.length ? ["/XD", ...skip] : [])]);
    if (code === 0) return { message: UNCHANGED };
  }
  let print: string | undefined;
  if (job.type === "svn") {
    if (!existsSync(job.program)) throw new Error(`svnadmin.exe가 없습니다: ${job.program}`);
    await phase("diff");
    print = `${job.method} ${await fingerprint(job.source, [])}`;
    if (isSame(marker, print) && !unfinished) return { message: "바뀐 것이 없어 새로 저장하지 않았습니다." };
    if (job.method === "dump") return runDump(job, phase, print);
  }
  await saveMarker(job, marker);
  // Full: update the oldest backup instead of copying everything again. A zip cannot be updated; it is removed at the end.
  if (!unfinished) {
    if (marker.snapshots.length >= job.keep && !marker.snapshots[0].endsWith(".zip")) {
      const oldest = marker.snapshots.shift()!;
      await fs.rename(path.join(job.dest, oldest), work);
    } else await fs.mkdir(work);
  }
  if (job.type === "perforce" && job.method !== "copy") await fillPerforce(job, work, phase, mark);
  else if (job.type === "perforce" || job.type === "gitea") await fillServer(job, work, phase, mark);
  else if (job.type === "svn") await hotcopy(job.program, job.source, work, phase);
  else {
    await phase("copy");
    await dropSkipped(work, job.skip ?? []);
    await copy(job, job.source, work, [], skip, COMMON, true);
  }
  return keepFolder(job, marker, work, phase, print);
}

const setState = (id: string, change: Partial<RunState>, entry?: LogEntry) =>
  update((d) => {
    if (!d.jobs.some((j) => j.id === id)) return;
    if (change.status === "running") delete d.trials?.[id]; // the real one says more
    d.state[id] = { ...d.state[id], ...change } as RunState;
    if (entry) addLog(d, id, entry);
  });

// Told once the state is saved, so that the next time is the right one.
async function report(id: string, entry: LogEntry) {
  const { jobs, state } = await read();
  const job = jobs.find((j) => j.id === id);
  if (job) tell(job, entry, nextTime(job, state[id]));
}

// Not tried again after the retry time: the next one is at the next set time.
const setCancelled = (id: string, began: number, step?: StepId) =>
  update((d) => {
    const job = d.jobs.find((j) => j.id === id);
    if (!job) return;
    const now = new Date().toISOString();
    const { message } = new Cancelled();
    d.state[id] = { ...d.state[id], status: "cancelled", phase: undefined, step, message, noSpace: false, finishedAt: now };
    job.scheduledFrom = now;
    addLog(d, id, { ok: false, cancelled: true, at: new Date(began).toISOString(), message, durationMs: Date.now() - began });
  });

export async function cancel(id: string) {
  const current = shared.runs.get(id);
  if (!current) throw new Error("백업 중이 아닙니다.");
  if (current.final) throw new Error("백업이 이미 저장되어 취소할 수 없습니다.");
  if (current.abort.signal.aborted) return;
  current.progress.stopped ??= current.progress.step;
  current.abort.abort();
  if (current.trial) {
    if (!current.begun) {
      shared.active.delete(id);
      shared.runs.delete(id);
    }
    return shared.changed?.();
  }
  if (current.begun) return setState(id, { phase: "취소하는 중" });
  // Still waiting for its turn: nothing to stop.
  try {
    await setCancelled(id, Date.now());
  } finally {
    shared.active.delete(id);
    shared.runs.delete(id);
  }
}

let awake = Date.now(); // when the dashboard came on, or the PC woke up
let ticked = Date.now();

// Waits until the dashboard has been on long enough: a backup asked for before that is booked.
async function settled(stop: AbortSignal) {
  while (!stop.aborted && Date.now() < awake + QUIET) {
    await new Promise<void>((done) => {
      const end = () => { clearTimeout(timer); stop.removeEventListener("abort", end); done(); };
      const timer = setTimeout(end, awake + QUIET - Date.now());
      stop.addEventListener("abort", end);
    });
  }
}

export async function start(id: string): Promise<boolean> {
  if (shared.updating) throw new Error("버전업하는 중입니다. 끝난 뒤에 누르세요.");
  if (shared.active.has(id)) return false;
  shared.active.add(id);
  const current = newRun();
  shared.runs.set(id, current);
  const startedAt = new Date().toISOString();
  try {
    await setState(id, { status: "running", phase: QUEUED, step: undefined, message: "", startedAt, finishedAt: undefined });
  } catch (e) {
    shared.active.delete(id);
    shared.runs.delete(id);
    throw e;
  }
  shared.queue = shared.queue.then(async () => {
    await settled(current.abort.signal);
    if (current.abort.signal.aborted) return; // cancelled while it waited
    current.begun = true;
    const began = Date.now();
    let ended: LogEntry | undefined; // not for a cancelled one: whoever did that knows
    let list: ReturnType<typeof steps> = [];
    const nameOf = (step?: StepId) => list.find((s) => s.id === step)?.name;
    const phase = (step: StepId) => {
      check();
      enter(current, step);
      const text = nameOf(step) ?? "";
      return setState(id, { phase: current.abort.signal.aborted ? `취소하는 중 (${text})` : text, step: current.progress.stopped ?? step });
    };
    try {
      const job = (await read()).jobs.find((j) => j.id === id);
      if (!job) return;
      list = steps(job);
      current.progress.began = current.progress.since = began;
      current.tell = () => shared.changed?.();
      const { message, size, count, same } = await within(current, () => run(job, phase));
      const now = new Date().toISOString();
      const durationMs = Date.now() - began;
      const last = current.progress.step;
      enter(current, last); // so that the last one is timed too
      const laps = last === list.at(-1)?.id && { laps: current.laps }; // not when it ended early because nothing changed
      await setState(id, { status: "ok", phase: undefined, step: undefined, ...laps, message, finishedAt: now, lastSuccess: now, lastSuccessStart: startedAt, noSpace: false, durationMs, count, same, ...(size !== undefined && { size }) }, (ended = { ok: true, at: new Date(began).toISOString(), message, size, durationMs }));
    } catch (e) {
      if (isCancel(e)) return void (await setCancelled(id, began, current.progress.stopped ?? current.progress.step).catch(console.error));
      console.error("backup failed", id, e);
      const message = (e as Error).message;
      const step = current.progress.stopped ?? current.progress.step;
      await setState(id, { status: "failed", phase: undefined, step, message, noSpace: ranOut(e), finishedAt: new Date().toISOString() }, (ended = { ok: false, at: new Date(began).toISOString(), message, ...stepEntry(list, step), durationMs: Date.now() - began })).catch(console.error);
    } finally {
      shared.active.delete(id);
      shared.runs.delete(id);
      shared.probes.delete(id);
      shared.changed?.();
      if (ended) void report(id, ended).catch((e) => console.error("not told", e));
    }
  });
  return true;
}

// Goes through the steps to see whether a backup would work. It takes its turn like one, but leaves the state, the schedule and what is kept as they are.
export function tryOut(id: string): boolean {
  if (shared.updating) throw new Error("버전업하는 중입니다. 끝난 뒤에 누르세요.");
  if (shared.active.has(id)) return false;
  shared.active.add(id);
  const current = newRun();
  current.trial = true;
  current.tell = () => shared.changed?.();
  shared.runs.set(id, current);
  shared.changed?.();
  shared.queue = shared.queue.then(async () => {
    await settled(current.abort.signal);
    if (current.abort.signal.aborted) return; // cancelled while it waited
    current.begun = true;
    current.progress.began = current.progress.since = Date.now();
    current.progress.skipped = [];
    const end = (trial: Trial | null, text: string, tone: Act["tone"]) => update((d) => {
      const job = d.jobs.find((j) => j.id === id);
      if (!job) return;
      if (trial) (d.trials ??= {})[id] = trial;
      addAct(d, job, text, tone);
    }).catch(console.error);
    let job: Job | undefined;
    try {
      const { jobs, state } = await read();
      job = jobs.find((j) => j.id === id);
      if (!job) return;
      const mine = job;
      const message = await within(current, async () => {
        let full = false;
        const place = async () => {
          const { snapshots, synced } = await readDest(mine);
          full = mine.method === "sync" ? !!synced : mine.method !== "zip" && mine.method !== "dump" && snapshots.length >= mine.keep && !snapshots[0].endsWith(".zip");
        };
        const phase = async (step: StepId) => {
          check();
          enter(current, step);
          shared.changed?.();
        };
        return rehearse(mine, { size: state[id]?.size, get full() { return full; } }, place, phase, (step) => void (current.progress.skipped = [...current.progress.skipped!, step]));
      });
      await end({ ok: true, at: new Date().toISOString(), message }, `시험 백업 통과 · ${message}`, "ok");
    } catch (e) {
      if (isCancel(e)) return void (await end(null, "시험 백업을 취소했습니다.", "off"));
      console.error("trial failed", id, e);
      const { step, skipped } = current.progress;
      const { message } = e as Error;
      await end({ ok: false, at: new Date().toISOString(), message, step, skipped }, `시험 백업 실패 · ${job && stepText(stepEntry(steps(job), step))}에서 멈춤 · ${message}`, "failed");
    } finally {
      shared.active.delete(id);
      shared.runs.delete(id);
      shared.changed?.();
    }
  });
  return true;
}

// The set time on the day `days` after `from`.
function atTime(from: number, days: number, time: string): number {
  const [hour, minute] = time.split(":").map(Number);
  const d = new Date(from);
  d.setDate(d.getDate() + days);
  return d.setHours(hour, minute, 0, 0);
}

function dueTime(job: Job, state?: RunState): number {
  if (!job.time && state?.status === "cancelled" && state.finishedAt) return Date.parse(state.finishedAt) + job.days * DAY;
  if (!job.time) return state?.lastSuccess ? Date.parse(state.lastSuccess) + job.days * DAY : 0;
  const last = state?.lastSuccessStart;
  if (job.weekdays) {
    // The first chosen weekday at the set time after the last success, or after it was switched on or changed.
    const after = Math.max(Date.parse(last ?? "") || 0, Date.parse(job.scheduledFrom ?? "") || 0);
    for (let i = 0; i <= 7; i++) {
      const t = atTime(after, i, job.time);
      if (t > after && job.weekdays.includes(new Date(t).getDay())) return t;
    }
  }
  const due = last ? atTime(Date.parse(last), job.days, job.time) : 0;
  // Switched on or changed after that moment: wait for the next time the clock shows the set time.
  const from = Date.parse(job.scheduledFrom ?? "") || 0;
  if (due >= from && due > 0) return due;
  const first = atTime(from, 0, job.time);
  return first >= from ? first : atTime(from, 1, job.time);
}

function nextTime(job: Job, state?: RunState): number | null {
  if (!job.enabled || job.draft) return null;
  const wait = job.retryMinutes ? job.retryMinutes * 60000 : RETRY;
  const retry = state?.status === "failed" && state.finishedAt ? Date.parse(state.finishedAt) + wait : 0;
  const next = Math.max(dueTime(job, state), retry);
  return next < awake + QUIET && Date.now() < awake + QUIET ? awake + QUIET : next;
}

function cancelView(id: string): JobView["cancel"] {
  const current = shared.runs.get(id);
  if (!current || current.final) return null;
  return current.abort.signal.aborted ? "going" : "can";
}

export async function list(): Promise<JobView[]> {
  const { jobs, state, logs, trials } = await read();
  return jobs.map((full) => {
    const { drive } = full;
    const job: Job = drive ? { ...full, drive: { ...(drive.s3 && { s3: { ...drive.s3, secretKey: undefined } }), clientId: drive.clientId, folder: drive.folder, files: drive.files, split: drive.split, splitGb: drive.splitGb, hasSecret: !!(drive.s3 ? drive.s3.secretKey : drive.clientSecret), connection: connection(drive) } } : full;
    const s = state[job.id] as RunState | undefined;
    const due = nextTime(job, s);
    const seen = probe(full);
    const run = shared.runs.get(job.id);
    return {
      ...job,
      ...judge(job, s, due, seen),
      ...(run?.trial && (run.begun ? { status: "running" as const, detail: `${steps(job).find((one) => one.id === run.progress.step)?.name ?? ""} (시험)` } : { status: "queued" as const, detail: "" })),
      next: due === null ? null : new Date(due || Date.now()).toISOString(),
      calm: !job.draft && !run?.begun && Date.now() < awake + QUIET ? new Date(awake + QUIET).toISOString() : null,
      lastSuccess: s?.lastSuccess ?? null,
      count: job.drive ? s?.count ?? null : seen?.destOk ? seen.count : null,
      size: s?.size ?? null,
      durationMs: s?.durationMs ?? null,
      progress: run?.begun && (run.trial || s?.status === "running") ? run.progress : null,
      trying: !!run?.trial,
      trial: trials?.[job.id] ?? null,
      stopped: s?.status === "failed" || s?.status === "cancelled" ? s.step ?? null : null,
      laps: s?.laps ?? null,
      cancel: cancelView(job.id),
      log: logs?.[job.id] ?? [],
    };
  });
}

// This program was closed while a service was off for a backup: switch it on before anything else runs.
async function switchOnAgain() {
  for (const [id, s] of Object.entries((await read()).state)) {
    const service = s.stoppedService;
    if (!service) continue;
    shared.queue = shared.queue.then(async () => {
      try {
        await startService(service);
        await setState(id, { stoppedService: undefined });
      } catch (e) {
        console.error("service did not start", service, e);
        const { message } = e as Error;
        await setState(id, { status: "failed", phase: undefined, step: undefined, message }).catch(console.error);
        await report(id, { ok: false, at: new Date().toISOString(), message, durationMs: 0 }).catch(console.error);
      }
    });
  }
}

export async function startScheduler() {
  if (shared.timer) return;
  const tick = async () => {
    if (Date.now() - ticked > TICK + 3 * 60 * 1000) awake = Date.now(); // the clock stood still: the PC slept
    ticked = Date.now();
    if (shared.updating) return;
    try {
      await emptyTrash();
      tidyActs();
      await keepKakao();
      const { jobs, state } = await read();
      for (const job of jobs) {
        const next = nextTime(job, state[job.id]);
        if (next !== null && next <= Date.now()) await start(job.id);
      }
    } catch (e) {
      console.error("schedule check failed", e);
    }
  };
  shared.timer = setInterval(tick, TICK);
  await switchOnAgain();
  // A backup that was running when the program closed did not finish.
  const { state } = await read();
  if (Object.values(state).some((s) => s.status === "running")) {
    const cut = await update((d) => {
      const cut: [string, LogEntry][] = [];
      for (const [id, s] of Object.entries(d.state)) {
        if (s.status !== "running") continue;
        const message = "프로그램이 꺼져서 중간에 멈췄습니다.";
        Object.assign(s, { status: "failed", phase: undefined, noSpace: false, message, finishedAt: new Date().toISOString() });
        const job = d.jobs.find((j) => j.id === id);
        const entry = { ok: false, at: s.startedAt, message, ...(job && stepEntry(steps(job), s.step)), durationMs: 0 }; // when it stopped is not known
        addLog(d, id, entry);
        cut.push([id, entry]);
      }
      return cut;
    });
    for (const [id, entry] of cut) await report(id, entry);
  }
}
