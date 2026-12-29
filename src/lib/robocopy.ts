import fs from "node:fs/promises";
import path from "node:path";
import { check, count } from "./cancel";
import { copyFolder, copyTree } from "./copytree";
import { exec, NoSpace } from "./exec";
import { windows } from "./platform";
import { dataDir } from "./store";
import { left } from "./zip";
import type { Job } from "./types";

// Copies folders with robocopy, which comes with Windows. Elsewhere copytree.ts does it.
export const STRICT = ["/MIR", "/XJ", "/NP", "/NDL", "/NFL"];
export const COMMON = [...STRICT, "/FFT"]; // two seconds of difference are none: some disks do not know better
export const additive = (how: string[]) => how.map((one) => (one === "/MIR" ? "/E" : one)); // leaves alone what is no longer in the original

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
export async function copy(job: Job, from: string, to: string, skipFiles: string[] = [], skipFolders: string[] = [], how = COMMON, ahead = false) {
  if (!windows) return copyFolder(from, to, skipFiles, skipFolders, how, ahead);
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

export const robocopySkip = (job: Job) => (job.skip ?? []).map((s) => (s.includes("\\") ? path.join(job.source, ...s.split("\\")) : s));

// Whether a copy would change nothing.
export async function sameFolder(from: string, to: string, skipFolders: string[]) {
  if (!windows) {
    const { copied, extra } = await copyTree(from, to, { how: COMMON, skipFiles: [], skipFolders, list: true });
    return !copied && !extra;
  }
  return (await exec("robocopy.exe", [from, to, ...COMMON, "/L", "/R:0", "/W:0", "/NJH", "/NJS", ...(skipFolders.length ? ["/XD", ...skipFolders] : [])])).code === 0;
}

// robocopy leaves a folder that is left out alone, also when an older backup that is being updated still has it.
export async function dropSkipped(work: string, skip: string[]) {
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
