import { checkNested } from "./store-path";
import { foldersOf } from "./folder-history";
import { FIXED } from "./fixed";
import fs from "node:fs/promises";
import path from "node:path";
import { lookAt } from "./clock";
import { accessToken, connection } from "./google";
import { isMany, spread } from "./places";
import { alsoOf, cloudName, gb, placeName, signsIn } from "./steps";
import { diskOf } from "./platform";
import { shared } from "./store";
import { MIRROR } from "./sync";
import { isAway } from "./held";
import type { Job, JobStatus, Probe, RoomView, RunState } from "./types";

export const MARKER = "backup-dashboard.json";
export const QUEUED = "차례 기다리는 중";

const FRESH = 30 * 1000; // look at the folders again after this long
const LATE = FIXED.late; // the schedule is checked once a minute, so allow a little more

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
  // One elsewhere is tested on the page, and by the backup itself.
  const missing = async () => { for (const at of isAway(job) ? [] : [job.source, ...alsoOf(job)]) if (!(await (job.type === "sqlite" ? isThere : isFolder)(at))) return at; };
  if (job.drive) return { missing: await missing(), destOk: true, count: null };
  const root = diskOf(job.dest);
  const [gone, destExists, rootOk] = await Promise.all([missing(), isFolder(job.dest), isFolder(root)]);
  let count = 0;
  for (const at of destExists || job.depot?.previous?.length ? foldersOf(job) : []) {
    try {
      await checkNested(at);
      const marker = JSON.parse(await fs.readFile(path.join(at.dest, MARKER), "utf8")) as { jobId?: string; snapshots: string[]; synced?: boolean };
      if (job.depot?.previous && marker.jobId !== job.id) continue;
      count += job.method === "sync" ? Number(!!marker.synced && await isThere(path.join(at.dest, MIRROR))) : (await Promise.all(marker.snapshots.map((s) => isThere(path.join(at.dest, s))))).filter(Boolean).length;
    } catch {
      // No backup made here yet.
    }
  }
  // The folder itself is made by the first backup, so its drive is enough.
  return { missing: gone, destOk: destExists || rootOk, count };
}

export const probePlace = (job: Job) => `${job.source}|${alsoOf(job).join("|")}|${job.dest}|${job.method === "sync"}`;

// Answers at once with what was last seen and looks again in the background: a network folder can be slow.
export function probe(job: Job, at: string): Probe | null {
  if (job.draft) return null;
  const key = `${job.id} ${at}`;
  const known = shared.probes.get(key);
  const place = probePlace(job);
  const same = known?.place === place ? known : undefined;
  if (!same || (!same.busy && Date.now() - same.at > FRESH)) {
    const entry = { place, at: Date.now(), busy: true, value: same?.value ?? null };
    shared.probes.set(key, entry);
    const before = JSON.stringify(entry.value);
    look(job)
      .then((value) => { entry.value = value; })
      .catch((e) => console.error("folder check failed", e))
      .finally(() => { entry.busy = false; entry.at = Date.now(); if (JSON.stringify(entry.value) !== before) shared.changed?.(); });
  }
  lookAt((shared.probes.get(key)!.busy ? Date.now() : same!.at) + FRESH + 1);
  return same?.value ?? null;
}

// The first one that applies is shown. With several places, one that is not there comes before how the last backup went. `seen`: one for each place.
export function judge(job: Job, state: RunState | undefined, due: number | null, seen: (Probe | null)[], rooms: Record<string, RoomView>): ReturnType<typeof judgeOne> {
  const full = Object.entries(rooms).filter(([, r]) => r.short === 2);
  const short = full.length ? `${full.map(([id]) => placeName(job, id)).join(", ")} 용량 부족. 약 ${gb(Math.max(...full.map(([, r]) => r.more)))} 더 필요` : "";
  const all = spread(job).flatMap((one, i) => one.placeOff ? [] : [judgeOne(one, state, due, seen[i], short)]);
  return (isMany(job) && (all.find((one) => one.status === "disconnected") ?? all.find((one) => one.status === "space"))) || all[0];
}

function judgeOne(job: Job, state: RunState | undefined, due: number | null, seen: Probe | null, short: string): { status: JobStatus; detail: string } {
  if (state?.status === "running") return state.phase === QUEUED ? { status: "queued", detail: "" } : { status: "running", detail: state.phase ?? "" };
  if (job.draft) return { status: "draft", detail: "" };
  if (job.returned) return { status: "off", detail: "" };
  if (seen?.missing) return { status: "disconnected", detail: `원본 폴더를 열 수 없음: ${seen.missing}` };
  if (job.drive && job.drive.connection !== "ok") {
    if (signsIn(job.drive.s3)) return { status: "disconnected", detail: job.drive.connection === "expired" ? `${cloudName(job.drive)} 연결 끊김. 설정에서 다시 연결 필요` : `${cloudName(job.drive)} 연결 안 됨. 설정에서 연결 필요` };
    if (job.drive.s3) return { status: "disconnected", detail: "비밀 키가 비어 있음. 설정에서 입력 필요" };
    return { status: "disconnected", detail: job.drive.connection === "expired" ? "구글 드라이브 API 연결 끊김. 설정에서 다시 연결 필요" : "구글 드라이브 API 연결 안 됨. 설정에서 구글 연결 필요" };
  }
  if (seen && !seen.destOk) return { status: "disconnected", detail: `저장할 위치를 열 수 없음: ${job.dest}` };
  if (state?.status === "failed" && state.noSpace) return { status: "space", detail: state.message };
  if (short) return { status: "space", detail: short };
  if (state?.status === "failed") return { status: job.enabled && !job.wait ? "retry" : "failed", detail: state.message };
  if (state?.status === "cancelled") return { status: "cancelled", detail: state.message };
  if (!job.enabled) return { status: "off", detail: "" };
  if (due && due + LATE >= Date.now()) lookAt(due + LATE + 1);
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
