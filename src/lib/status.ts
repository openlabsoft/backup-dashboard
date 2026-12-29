import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { accessToken, connection } from "./google";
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
  Promise.race([work, new Promise<never>((_, no) => setTimeout(() => no(new Error("timeout")), ms))]);

async function look(job: Job): Promise<Probe> {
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
      count = job.method === "sync" ? Number(!!marker.synced && existsSync(path.join(job.dest, MIRROR))) : marker.snapshots.filter((s) => existsSync(path.join(job.dest, s))).length;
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
export function probe(job: Job): Probe | null {
  if (job.draft) return null;
  const known = shared.probes.get(job.id);
  const place = `${job.source}|${job.dest}|${job.method === "sync"}`;
  const same = known?.place === place ? known : undefined;
  if (!same || (!same.busy && Date.now() - same.at > FRESH)) {
    const entry = { place, at: Date.now(), busy: true, value: same?.value ?? null };
    shared.probes.set(job.id, entry);
    look(job)
      .then((value) => { entry.value = value; })
      .catch((e) => console.error("folder check failed", e))
      .finally(() => { entry.busy = false; entry.at = Date.now(); shared.changed?.(); });
  }
  return same?.value ?? null;
}

// The first one that applies is shown.
export function judge(job: Job, state: RunState | undefined, due: number | null, seen: Probe | null): { status: JobStatus; detail: string } {
  if (job.draft) return { status: "draft", detail: "" };
  if (state?.status === "running") return state.phase === QUEUED ? { status: "queued", detail: "" } : { status: "running", detail: state.phase ?? "" };
  if (seen && !seen.sourceOk) return { status: "disconnected", detail: `백업할 폴더를 열 수 없습니다: ${job.source}` };
  if (job.drive && job.drive.connection !== "ok") {
    if (signsIn(job.drive.s3)) return { status: "disconnected", detail: job.drive.connection === "expired" ? `${cloudName(job.drive)} 연결이 끊겼습니다. 설정에서 연결하기를 다시 누르세요.` : `${cloudName(job.drive)}에 연결되지 않았습니다. 설정에서 연결하기를 누르세요.` };
    if (job.drive.s3) return { status: "disconnected", detail: "비밀 키가 비어 있습니다. 설정에서 넣어 주세요." };
    return { status: "disconnected", detail: job.drive.connection === "expired" ? "구글 드라이브 연결이 끊겼습니다. 설정에서 구글 연결을 다시 누르세요." : "구글 드라이브가 연결되지 않았습니다. 설정에서 구글 연결을 누르세요." };
  }
  if (seen && !seen.destOk) return { status: "disconnected", detail: `저장할 위치를 열 수 없습니다: ${job.dest}` };
  if (state?.status === "failed" && state.noSpace) return { status: "space", detail: state.message };
  const needsNewFolder = seen && ((job.type === "gitea" && job.method !== "copy" && job.method !== "sync") || isRemote(job.type) || job.method === "zip" || job.method === "dump" || (seen.count ?? 0) < (job.method === "sync" ? 1 : job.keep));
  if (needsNewFolder && seen.free !== null && state?.size && seen.free < state.size) {
    return { status: "space", detail: "남은 공간이 지난 백업 용량보다 작습니다." };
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
