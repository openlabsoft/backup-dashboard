import { log } from "./log";
import { FIXED } from "./fixed";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import { pipeline } from "node:stream/promises";
import { always, check, count, signal, sleep, stopped } from "./cancel";
import { exec, NoSpace } from "./exec";
import { partsOf } from "./extra";
import { fold, isRoot, windows } from "./platform";
import { unixControl, unixState } from "./services";
import { alsoOf } from "./steps";
import type { Job, StepId } from "./types";
import { checkHealthUrl, text } from "./validate";
import { readZip, zipFolder } from "./zip";

const WAIT = FIXED.service; // for the service to stop, to start, and for Gitea to answer
const DENIED = 5; // Windows error codes
const NOT_FOUND = 1060;

type Phase = (step: StepId) => Promise<void>;

export async function serviceState(name: string): Promise<string> {
  if (!windows) return unixState(name);
  const { code, output } = await exec("sc.exe", ["query", name]);
  if (code === NOT_FOUND) throw new Error(`서비스를 찾을 수 없음: ${name}`);
  // The label before the colon can be translated, the state name is not.
  const state = output.match(/:\s+[1-7]\s+(STOPPED|START_PENDING|STOP_PENDING|RUNNING|CONTINUE_PENDING|PAUSE_PENDING|PAUSED)\b/)?.[1];
  if (code !== 0 || !state) throw new Error(`서비스 상태를 확인하지 못함: ${name} (${code})`);
  return state;
}

// Only looks: nothing is stopped or started.
export async function testService(value: unknown): Promise<string> {
  const name = text(value);
  if (!name) throw new Error("서비스 이름 필요");
  if (name.length > 256 || /[\\/"\0]|^-/.test(name)) throw new Error("서비스 이름이 올바르지 않음");
  const state = await serviceState(name);
  if (state === "RUNNING") return "정상";
  return state === "STOPPED" ? "서비스가 있지만 지금은 꺼져 있음" : "정상";
}

async function control(name: string, verb: "stop" | "start") {
  if (!windows) return unixControl(name, verb);
  const { code } = await exec("sc.exe", [verb, name]);
  if (code === DENIED) throw new Error(`"${name}" 서비스를 끄고 켤 권한이 없음. 프로그램을 관리자 권한으로 켜야 함`);
}

export async function stopService(name: string) {
  if ((await serviceState(name)) === "STOPPED") return;
  await control(name, "stop");
  for (const end = Date.now() + WAIT; Date.now() < end; await sleep(500)) {
    if ((await serviceState(name)) === "STOPPED") return;
  }
  throw new Error(`"${name}" 서비스가 꺼지지 않음`);
}

// Asks again until it runs: a start can fail while a file is still held.
export async function startService(name: string) {
  for (const end = Date.now() + WAIT; Date.now() < end; await sleep(1000)) {
    const state = await serviceState(name);
    if (state === "RUNNING") return;
    if (state === "STOPPED" || state === "LOADED") await control(name, "start");
  }
  throw new Error(`"${name}" 서비스가 다시 켜지지 않음. 직접 켜야 함`);
}

// Gitea refuses to run as root: then it runs as the one its folder belongs to, who has to be able to write to `folders`.
async function asOwner(job: Job, folders: string[]) {
  if (windows || !isRoot()) return {};
  const { uid, gid } = await fs.stat(job.configFile!).then((s) => (s.uid ? s : fs.stat(job.source)));
  if (!uid) return {};
  for (const folder of folders) await fs.chown(folder, uid, gid);
  const name = (await exec("id", ["-nu", String(uid)])).output;
  return { uid, gid, env: { ...process.env, USER: name, LOGNAME: name, HOME: folders.at(-1)! } };
}

async function dump(job: Job, zip: string, temp: string) {
  const args = ["dump", "-c", job.configFile!, "--work-path", job.source, "--type", "zip", "--file", zip, "--tempdir", temp, "--quiet"];
  const { code, output } = await exec(job.program, args, { cwd: temp, ...(await asOwner(job, [path.dirname(zip), temp])) });
  if (code === 0) return;
  if (/not enough space|no space left|공간이 부족/i.test(output)) throw new NoSpace("중간 저장 폴더의 용량이 모자람");
  throw new Error(`gitea dump가 실패함. ${output.slice(-300)}`.trim());
}

export async function testHealth(value: unknown): Promise<string> {
  const url = text(value);
  if (!url) throw new Error("상태 확인 주소 필요");
  checkHealthUrl(url);
  const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(5000) }).catch(() => {
    throw new Error("응답 없음. 주소가 다르거나 Gitea가 꺼져 있음");
  });
  if (!r.ok) throw new Error(`응답이 정상이 아님. (${r.status})`);
  return "정상";
}

// Whether it does right now.
export const isUp = (url: string) => fetch(url, { cache: "no-store", signal: AbortSignal.timeout(5000) }).then((r) => r.ok, () => false);
export async function answers(url: string) {
  for (const end = Date.now() + WAIT; Date.now() < end; await sleep(2000)) {
    if (await isUp(url)) return;
  }
  throw new Error(`Gitea를 켰지만 응답하지 않음: ${url}`);
}

// Windows' own tar reads zip files. The list is read line by line because it can be very long.
async function checkZip(zip: string) {
  if (!windows) return void (await readZip(zip, { needs: ["app.ini", "gitea-db.sql"] }));
  const tar = spawn(path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe"), ["-tf", zip], { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
  const ended = new Promise<number>((done) => tar.once("error", () => done(-1)).once("close", (code) => done(code ?? -1)));
  const stop = signal();
  const kill = () => tar.kill();
  stop?.addEventListener("abort", kill, { once: true });
  const missing = new Set(["app.ini", "gitea-db.sql"]);
  for await (const line of createInterface({ input: tar.stdout })) missing.delete(line.trim());
  const code = await ended;
  stop?.removeEventListener("abort", kill);
  check();
  if (code !== 0) throw new Error("압축 파일이 깨짐");
  if (missing.size) throw new Error(`압축 파일에 있어야 할 것이 없음: ${[...missing].join(", ")}`);
}

// All of the file, or only the bytes from start to end (included).
export async function hash(file: string, range?: { start: number; end: number }, seen?: (bytes: number) => void) {
  const sum = createHash("sha256");
  for await (const part of createReadStream(file, { highWaterMark: 1024 * 1024, ...range })) {
    check();
    sum.update(part);
    seen?.(part.length);
  }
  return sum.digest("hex");
}

// Gitea makes the backup itself, instead of its folder being taken.
export const byItself = (job: Job) => job.method !== "copy" && job.method !== "zip" && job.method !== "sync";

// Where Gitea keeps what, as its settings say: every folder that it uses, with the line that says so.
async function placesIn(source: string, configFile: string) {
  const use = "해결 방법은 백업 파일 양식을 덤프로 변경.";
  const lines = (await fs.readFile(configFile, "utf8")).split(/\r?\n/);
  let section = "", base = source, database = "", elsewhere = "";
  const places: { key: string; value: string; file: boolean }[] = [];
  for (const line of lines) {
    const head = line.match(/^\s*\[(.+?)\]\s*$/);
    if (head) { section = head[1].trim().toLowerCase(); continue; }
    const [, key, raw] = line.match(/^\s*([A-Za-z_]+)\s*=\s*(.*?)\s*$/) ?? [];
    const value = raw?.replace(/^(["`'])(.*)\1$/, "$2");
    if (!value) continue;
    if (!section && key === "WORK_PATH") base = value;
    else if (section === "database" && key === "DB_TYPE") database = value.toLowerCase();
    else if (key === "STORAGE_TYPE" && value !== "local") elsewhere = `일부 파일이 다른 저장소(${value})에 있어 폴더에 들어 있지 않음. ${use}`;
    else if (section !== "git" && !section.startsWith("log") && /^(ROOT|PATH|APP_DATA_PATH|LFS_CONTENT_PATH|\w+_UPLOAD_PATH)$/.test(key)) places.push({ key: `[${section}] ${key}`, value, file: section === "database" });
  }
  if (database !== "sqlite3") elsewhere = `데이터베이스(${database || "종류 모름"})가 Gitea 폴더에 들어 있지 않음. ${use}`;
  const all = [{ key: "WORK_PATH", value: base, file: false }, ...places].map(({ key, value, file }) => {
    const at = path.normalize(path.isAbsolute(value) ? value : path.join(base, value));
    return { key, value, folder: file ? path.dirname(at) : at };
  });
  return { all: [{ key: "설정 파일", value: configFile, folder: path.dirname(path.normalize(configFile)) }, ...all], elsewhere };
}
const within = (tops: string[], folder: string) => tops.some((top) => fold(path.join(folder, path.sep)).startsWith(fold(path.join(path.normalize(top), path.sep))));

// The folders are a whole backup only when the database and everything else is inside them. Says so before Gitea is switched off for nothing.
export async function checkInside(job: Job) {
  const { all, elsewhere } = await placesIn(job.source, job.configFile!);
  if (elsewhere) throw new Error(elsewhere);
  const out = all.find(({ folder }) => !within([job.source, ...alsoOf(job)], folder));
  if (out) throw new Error(`Gitea가 쓰는 폴더가 Gitea 폴더 밖에 있음: ${out.key} = ${out.value}. 해결 방법은 추가할 폴더에 넣기 또는 백업 파일 양식을 덤프로 변경`);
}

// Which folders have to be added for that, without one that lies in another.
export async function outside(source: string, configFile: string): Promise<string[]> {
  const { all } = await placesIn(source, configFile);
  const out = [...new Map(all.filter(({ folder }) => !within([source], folder)).map(({ folder }) => [fold(folder), folder])).values()];
  return out.filter((one) => !out.some((other) => other !== one && within([other], one)));
}

export function checkSettings(job: Job) {
  if ((!job.tempDir && (byItself(job) || job.drive)) || !job.configFile || !job.service || !job.healthUrl) throw new Error("Gitea 설정에 빠진 칸이 있음");
  if (byItself(job) && !existsSync(job.program)) throw new Error(`Gitea 실행 파일이 없음: ${job.program}`);
  if (!existsSync(job.configFile)) throw new Error(`Gitea 설정 파일이 없음: ${job.configFile}`);
}

export async function copyChecked(zip: string, target: string, phase: Phase) {
  try {
    await phase("put");
    const stop = signal();
    const { size } = await fs.stat(zip);
    let done = 0;
    const seen = (total: number) => (bytes: number) => count((done += bytes), total);
    const copied = seen(size);
    await pipeline(createReadStream(zip, { highWaterMark: 1024 * 1024 }).on("data", (part) => copied(part.length)), createWriteStream(target), ...(stop ? [{ signal: stop }] : []));
    await phase("compare");
    done = 0;
    const [original, copy] = await Promise.all([hash(zip, undefined, seen(size * 2)), hash(target, undefined, seen(size * 2))]);
    if (original !== copy) throw new Error("저장한 파일이 원본과 다름");
  } catch (e) {
    await fs.rm(target, { force: true }).catch(console.error);
    throw e;
  }
}

// Does `work` with Gitea off. Nothing may keep it from being switched on again, a cancel included.
// `mark` remembers that the service is off, in case this program is closed meanwhile.
export async function giteaOff(job: Job, phase: Phase, mark: (service?: string) => Promise<void>, work: () => Promise<void>) {
  const service = job.service!;
  await phase("off");
  await serviceState(service);
  await mark(service);
  try {
    log(`switching off "${service}"`);
    await stopService(service);
    log(`"${service}" is off`);
    await work();
  } catch (e) {
    stopped();
    throw e;
  } finally {
    await always(async () => {
      await phase("on").catch(console.error);
      await startService(service);
      log(`"${service}" is on again`);
      await mark(undefined).catch(console.error);
    }).catch((e) => {
      stopped("on");
      throw e;
    });
  }
  await phase("answer");
  await answers(job.healthUrl!);
}

// A folder of its own in the one for work in progress, gone afterwards.
export async function inTemp<T>(job: Job, work: (own: string) => Promise<T>): Promise<T> {
  const own = path.join(job.tempDir!, `backup-dashboard-${job.id}`);
  const clean = () => fs.rm(own, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  await clean();
  await fs.mkdir(path.join(own, "tmp"), { recursive: true }).catch((e: NodeJS.ErrnoException) => {
    throw new Error(`중간 저장 폴더를 열 수 없음: ${job.tempDir} (${e.code})`);
  });
  try {
    return await work(own);
  } finally {
    await clean().catch(console.error);
  }
}

// Hands the finished, checked zip to `store`, with Gitea running again.
export async function backupGitea<T>(job: Job, phase: Phase, mark: (service?: string) => Promise<void>, store: (zip: string) => Promise<T>): Promise<T> {
  return inTemp(job, async (own) => {
    const zip = path.join(own, "gitea.zip");
    let count = 0;
    await giteaOff(job, phase, mark, async () => {
      await phase(byItself(job) ? "dump" : "zip");
      if (byItself(job)) await dump(job, zip, path.join(own, "tmp"));
      else count = await zipFolder(partsOf(job), zip, [], job.method === "zip").catch((e: Error) => {
        // Gitea is off by now: then it is another one, or something else, that has the file open.
        throw /읽지 못한 파일/.test(e.message) ? new Error(`${e.message}. "${job.service}" 서비스를 끈 뒤에도 파일이 잠겨 있음. 서비스 이름이 다르거나 Gitea가 하나 더 켜져 있음`) : e;
      });
    });
    await phase("verify");
    await (byItself(job) ? checkZip(zip) : readZip(zip, { count }));
    return store(zip);
  });
}
