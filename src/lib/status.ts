import fs from "node:fs/promises";
import path from "node:path";
import { accessToken, connection } from "./google";
import { isMany, spread } from "./places";
import { cloudName, signsIn } from "./steps";
import { diskOf } from "./platform";
import { shared } from "./store";
import { MIRROR } from "./sync";
import { isRemote } from "./validate";
import type { Job, JobStatus, Probe, RunState } from "./types";

export const MARKER = "backup-dashboard.json";
export const QUEUED = "차례 기다리는 중";

const FRESH = 30 * 1000; // look at the folders again after this long
const LATE = 90 * 1000; // the schedule is checked once a minute, so allow a little more

const within = <T>(work: Promise<T>, ms: number) =>
  new Promise<T>((done, no) => {
    const timer = setTimeout(() => no(new Error("timeout")), ms);
    work.then(done, no).finally(() => clearTimeout(timer));
  });

async function look(job: Job): Promise<Probe> {
  // Never the kind that waits: a network folder that does not answer would hold up the whole program.
  const isThere = (p: string) => within(fs.access(p), 5000).then(() => true, () => false);
  const isFolder = (p: string) => within(fs.stat(p), 5000).then((s) => s.isDirectory(), () => false);
  if (job.drive && !job.drive.s3 && connection(job.drive) === "ok") await accessToken(job).catch((e) => console.error("google check failed", (e as Error).message));
  if (job.drive) return { sourceOk: isRemote(job.type) || await isFolder(job.source), destOk: true, count: null, free: null };
  const remote = isRemote(job.type); // tested on the page, and by the backup itself
  const root = diskOf(job.dest);
  const [sourceOk, destExists, rootOk] = await Promise.all([remote || isFolder(job.source), isFolder(job.dest), isFolder(root)]);
  let count = 0;
  let free: number | null = null;
  if (destExists) {
    try {
      const marker = JSON.parse(await fs.readFile(path.join(job.dest, MARKER), "utf8")) as { snapshots: string[]; synced?: boolean };
      count = job.method === "sync" ? Number(!!marker.synced && await isThere(path.join(job.dest, MIRROR))) : (await Promise.all(marker.snapshots.map((s) => isThere(path.join(job.dest, s))))).filter(Boolean).length;
    } catch {
      // No backup made here yet.
    }
  }
  if (rootOk) {
    const s = await fs.statfs(destExists ? job.dest : root).catch(() => null);
    if (s) free = s.bavail * s.bsize;
  }
  // The folder itself is made by the first backup, so its drive is enough.
  return { sourceOk, destOk: destExists || rootOk, count, free };
}

// Answers at once with what was last seen and looks again in the background: a network folder can be slow.
export function probe(job: Job, at: string): Probe | null {
  if (job.draft) return null;
  const key = `${job.id} ${at}`;
  const known = shared.probes.get(key);
  const place = `${job.source}|${job.dest}|${job.method === "sync"}`;
  const same = known?.place === place ? known : undefined;
  if (!same || (!same.busy && Date.now() - same.at > FRESH)) {
    const entry = { place, at: Date.now(), busy: true, value: same?.value ?? null };
    shared.probes.set(key, entry);
    look(job)
      .then((value) => { entry.value = value; })
      .catch((e) => console.error("folder check failed", e))
      .finally(() => { entry.busy = false; entry.at = Date.now(); shared.changed?.(); });
  }
  return same?.value ?? null;
}

// The first one that applies is shown. With several places, one that is not there comes before how the last backup went. `seen`: one for each place.
export function judge(job: Job, state: RunState | undefined, due: number | null, seen: (Probe | null)[]): ReturnType<typeof judgeOne> {
  const all = spread(job).map((one, i) => judgeOne(one, state, due, seen[i]));
  return (isMany(job) && (all.find((one) => one.status === "disconnected") ?? all.find((one) => one.status === "space"))) || all[0];
}

function judgeOne(job: Job, state: RunState | undefined, due: number | null, seen: Probe | null): { status: JobStatus; detail: string } {
  if (job.draft) return { status: "draft", detail: "" };
  if (state?.status === "running") return state.phase === QUEUED ? { status: "queued", detail: "" } : { status: "running", detail: state.phase ?? "" };
  if (seen && !seen.sourceOk) return { status: "disconnected", detail: `원본 폴더를 열 수 없음: ${job.source}` };
  if (job.drive && job.drive.connection !== "ok") {
    if (signsIn(job.drive.s3)) return { status: "disconnected", detail: job.drive.connection === "expired" ? `${cloudName(job.drive)} 연결 끊김. 설정에서 다시 연결 필요` : `${cloudName(job.drive)} 연결 안 됨. 설정에서 연결 필요` };
    if (job.drive.s3) return { status: "disconnected", detail: "비밀 키가 비어 있음. 설정에서 입력 필요" };
    return { status: "disconnected", detail: job.drive.connection === "expired" ? "구글 드라이브 연결 끊김. 설정에서 다시 연결 필요" : "구글 드라이브 연결 안 됨. 설정에서 구글 연결 필요" };
  }
  if (seen && !seen.destOk) return { status: "disconnected", detail: `저장할 위치를 열 수 없음: ${job.dest}` };
  if (state?.status === "failed" && state.noSpace) return { status: "space", detail: state.message };
  const needsNewFolder = seen && ((job.type === "gitea" && job.method !== "copy" && job.method !== "sync") || isRemote(job.type) || job.method === "zip" || job.method === "dump" || (seen.count ?? 0) < (job.method === "sync" ? 1 : job.keep));
  if (needsNewFolder && seen.free !== null && state?.size && seen.free < state.size) {
    return { status: "space", detail: "남은 공간이 지난 백업 용량보다 작음" };
  }
  if (state?.status === "failed") return { status: job.enabled && !job.wait ? "retry" : "failed", detail: state.message };
  if (state?.status === "cancelled") return { status: "cancelled", detail: state.message };
  if (!job.enabled) return { status: "off", detail: "" };
  if (due && due < Date.now() - LATE) return { status: "late", detail: "" };
  return state ? { status: "ok", detail: state.message } : { status: "waiting", detail: "" };
}

export async function folderSize(root: string): Promise<number> {
  let total = 0;
  const folders = [root];
  while (folders.length) {
    const dir = folders.pop()!;
    const files: string[] = [];
    for (const e of await fs.readdir(dir, { withFileTypes: true })) {
      if (e.isDirectory()) folders.push(path.join(dir, e.name));
      else if (e.isFile()) files.push(path.join(dir, e.name));
    }
    for (let i = 0; i < files.length; i += 32) {
      const sizes = await Promise.all(files.slice(i, i + 32).map(async (f) => (await fs.stat(f)).size));
      for (const size of sizes) total += size;
    }
  }
  return total;
}
