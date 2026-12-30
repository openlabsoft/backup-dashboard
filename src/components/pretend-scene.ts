import { HELD } from "@/lib/held";
import { cloudName, stepEntry, steps } from "@/lib/steps";
import type { Drive, JobType, JobView, LogEntry, StepId } from "@/lib/types";
import { cardName } from "@/lib/names";
import { pastDrills } from "./pretend-drills";
import { COPIES, copiesOf, fill, linksOf } from "./pretend-stores";
import { between, type Disk, diskOf, type Ends, isLost, keepLog, keptOf, logs, lostText, MAKES, now, one, OURS, type Pc, SAVES, set, sumOf } from "./pretend-state";

// What is made at once in developer mode: PCs and cards with all they did so far.
const DAY = 86_400_000, TB = 1e12;
const TYPES: JobType[] = ["gitea", "postgres", "docker", "folder", "jenkins", "mysql", "perforce", "mongodb", "gitlab", "redis", "teamcity", "oracle", "svn", "mariadb", "mssql"];
export const typeAt = (i: number) => TYPES[i % TYPES.length];
export const CARDS = 5; // on each PC
export const TROUBLES = [["full", "용량 부족"], ["cloud", "클라우드 끊김"], ["old", "옛날 버전"], ["late", "오래된 백업"]] as const;
export type Trouble = (typeof TROUBLES)[number][0];
export type Scene = { pcs: number; runs: number; files: number; drills: boolean; troubles: Trouble[] };
const LATE = 9; // days without a backup

let made = 0, madePcs = 0;
export const startOver = () => { made = madePcs = 0; };

const no2 = (n: number) => String(n).padStart(2, "0");
const nameAt = (type: string, at: Date) => `${type}-${at.getFullYear()}${no2(at.getMonth() + 1)}${no2(at.getDate())}-${no2(at.getHours())}${no2(at.getMinutes())}${no2(at.getSeconds())}`;
const LOOSE: JobType[] = ["folder", "docker", "jenkins", "svn"]; // kept as folders on a disk
export function good(job: JobView, at: Date) {
  const name = nameAt(job.prefix!, at), { drive } = job;
  if (drive) return drive.s3 ? `${name}.zip 파일을 3개로 나눠 ${cloudName(drive)}에 저장 완료` : `${name}.zip 파일을 ${cloudName(drive)}에 저장 완료`;
  return LOOSE.includes(job.type) ? `${name} 폴더에 저장 완료` : `${name}.zip 파일로 저장 완료`;
}
export const next = (time: string) => { const at = new Date(); at.setHours(Number(time.slice(0, 2)), Number(time.slice(3)), 0, 0); if (at.getTime() < Date.now()) at.setDate(at.getDate() + 1); return at.toISOString(); };

// Why a backup can fail, in the words of the real ones, and at which step.
function reasons(job: JobView): [StepId, string][] {
  const { drive } = job, all: [StepId, string][] = [
    ["look", "로그인할 수 없음. 계정 또는 비밀번호 문제"], ["look", "서버에 연결할 수 없음. 주소 또는 포트 문제"],
    ["off", "컨테이너를 끄고 켤 수 없음"], ["answer", "서버를 켰지만 응답하지 않음. 서버 확인 필요"], ["copy", "원본 폴더가 비어 있어서 멈춤"],
    ["verify", "압축 파일이 깨짐"], ["verify", "저장한 파일이 원본과 다름"], ["compare", "저장한 파일이 원본과 다름"],
    ["upload", drive?.s3 ? `${cloudName(drive)}에 연결할 수 없음. 인터넷 문제` : "구글에 연결할 수 없음. 인터넷 문제"], ["upload", drive?.s3 ? "올린 파일이 원본과 다름" : "구글 드라이브로 보내는 중 진행이 멈춤"],
  ];
  const list = steps(job), can = all.filter(([id]) => list.some((s) => s.id === id));
  return can.length ? can : [[list[list.length - 1].id, "저장할 위치를 열 수 없음"]];
}
export function failure(job: JobView): { step: StepId; message: string } {
  const list = steps(job);
  if (isLost(job)) return { step: list[0].id, message: lostText(job) };
  const [step, message] = one(reasons(job));
  return { step, message };
}

// A single card added from the dashboard starts without settings or history.
const virtualName = (type: JobType, pc: string) => cardName(type, now.jobs.filter((job) => (job.pc ?? "") === pc), true);

export function blankCard(type: JobType, pc: string): JobView {
  const n = ++made;
  return {
    id: OURS + n, pc, drillSkipTested: true, drillNext: null, type, name: virtualName(type, pc), prefix: "virtual-" + type + "-" + n,
    source: "", address: "", program: "", dest: "", days: 0, keep: 0, draft: true, enabled: true,
    status: "draft", detail: "", calm: null, next: null, lastSuccess: null, count: 0, size: null, durationMs: null,
    progress: null, trying: false, trial: null, stopped: null, laps: null, cancel: null, saved: null, rooms: {}, log: [],
  };
}

type Past = { runs: number; keep: number; ends: Ends; size: [number, number]; drive?: Drive };
export function card(type: JobType, pc: string, { runs, keep, ends, size: [least, most], drive }: Past = { runs: 6, keep: 3, ends: "mixed", size: [2e7, 9e10] }): JobView {
  const name = virtualName(type, pc);
  const n = ++made, time = `${no2((n * 7) % 24)}:${n % 2 ? "30" : "00"}`, whole = Math.round(between(least, most));
  const held = Object.hasOwn(HELD, type) || type === "forgejo" || type === "gitlab";
  const job: JobView = {
    id: `${OURS}${n}`, pc: pc || undefined, type, name, ...(pc && linksOf(pc, name, drive)), source: held ? "" : "/virtual", address: "", program: "", dest: drive ? "" : pc ? `${SAVES}\\virtual\\backup` : "/virtual/backup", tempDir: pc ? `${MAKES}\\virtual\\temp` : "/virtual/temp", ...(drive && { drive }), ...(held && { via: "docker", container: "virtual" }),
    prefix: `virtual-${type}`, time, days: 1, keep, retryMinutes: 30, enabled: true,
    status: "ok", detail: "", calm: null, next: next(time), lastSuccess: null, count: 0, size: whole, durationMs: null,
    progress: null, trying: false, trial: null, stopped: null, laps: null, cancel: null, saved: null, drillSkipTested: true, drillNext: null, drilled: null, drilling: null, rooms: {}, log: [],
  };
  const last = new Date(next(time)), list = steps(job);
  const log: LogEntry[] = Array.from({ length: runs }, (_, i) => {
    const at = new Date(last); // by the calendar: a day is not always as long
    at.setDate(at.getDate() - i - 1);
    at.setSeconds(Math.floor(between(1, 50)));
    const fails = ends !== "ok" && (i ? (n * 3 + i) % 11 === 0 : ends === "failed" || n % 4 === 0), size = Math.round(whole * Math.max(0.4, 1 - i * 0.0015) * between(0.99, 1.01)), { step, message } = failure(job);
    return fails ? { ok: false, at: at.toISOString(), message, durationMs: Math.round(between(4e3, 9e4)), ...stepEntry(list, step) } : { ok: true, at: at.toISOString(), message: good(job, at), durationMs: Math.round(size / 6e4 + between(4e3, 2e4)), size };
  });
  const its = { ...job, ...told(job, log) };
  if (pc) fill(its, n);
  return its;
}

// What its card says after all that is in the log.
function told(job: JobView, log: LogEntry[]): Partial<JobView> {
  const last = log.find((e) => e.ok), [newest] = log, first = log.at(-1);
  return {
    log: keepLog(job.id, log), count: Math.min(job.keep, log.filter((e) => e.ok && !e.gone).length), status: newest?.ok === false ? "failed" : "ok", detail: newest?.message ?? "",
    stopped: newest?.ok === false ? steps(job).find((s) => s.name === newest.step)?.id ?? null : null, lastSuccess: last?.at ?? null, durationMs: last?.durationMs ?? null, size: last?.size ?? job.size,
    ...(first && { scheduledFrom: new Date(Date.parse(first.at) - 3_600_000).toISOString() }),
  };
}

// The next size a disk is sold in that has room for these and for what comes.
const roomFor = (bytes: number) => { let total = TB; while (total * 0.7 < bytes) total *= 2; return total; };
const disk = (id: string, total: number, rest: number, cloud?: Disk["cloud"]): Disk => ({ id, name: cloud ? cloudName(cloud) : id, total, rest, ...(cloud && { cloud }) });
const copies = (): Disk => ({ ...disk(COPIES, 4 * TB, 0.8 * TB), used: (jobs) => jobs.reduce((n, j) => n + copiesOf(j).reduce((all, { files }) => all + sumOf(files), 0), 0) });
export const newPc = (): Pc => ({ id: `${OURS}pc-${++madePcs}`, name: `가상 PC ${madePcs}`, online: true, behind: 0, disks: [disk(MAKES, TB, 0.6 * TB), disk(SAVES, 4 * TB, TB), copies()] });

const GOOGLE: Drive = { clientId: "", folder: "virtual", connection: "ok", way: { mine: true, names: ["백업", "virtual"], at: "" } };
const DROPBOX: Drive = { ...GOOGLE, way: undefined, s3: { kind: "dropbox", region: "", bucket: "", prefix: "virtual", accessKey: "virtual" } };

// Everything as it was asked for, at once, instead of what was there.
export function build({ pcs: many, runs, files, drills, troubles }: Scene) {
  const pcs: Pc[] = [], jobs: JobView[] = [];
  for (let p = 0; p < many; p++) {
    const pc = newPc(), has = (which: Trouble) => { const i = troubles.indexOf(which); return i >= 0 && i % many === p; }; // each on a PC of its own, as long as there are enough
    const own = Array.from({ length: CARDS }, (_, i) => {
      const drive = i === 1 ? { ...GOOGLE, ...(has("cloud") && { ends: new Date(Date.now() + 0.8 * DAY).toISOString() }) } : i === 3 ? { ...DROPBOX } : undefined;
      let job = card(typeAt(p * CARDS + i), pc.id, { runs, keep: files, ends: now.ends, size: [3e8, 1.6e10], drive });
      if (i === 2 && has("late")) { const log = logs.get(job.id)!.slice(LATE), at = log.findIndex((e) => e.ok); job = { ...job, ...told(job, log.slice(Math.max(0, at))) }; }
      if (drills) job = { ...job, ...pastDrills(job, runs > 100 ? 30 : 7) };
      return i === 3 && has("cloud") ? { ...job, drive: { ...job.drive!, connection: "expired" as const, s3: { ...job.drive!.s3!, expired: true } } } : job;
    });
    const used = (id: string) => own.filter((j) => diskOf(j) === id).reduce((n, j) => n + sumOf(keptOf(j)), 0);
    const needs = (id: string) => own.filter((j) => diskOf(j) === id).reduce((n, j) => n + (j.keep - (j.count ?? 0) + 1) * j.size! * 1.2, 0);
    const fit = (id: string, cloud?: Disk["cloud"]) => { const total = roomFor(used(id) + needs(id)); return disk(id, total, total * 0.1, cloud); };
    const saves = fit(SAVES);
    if (has("full")) saves.rest = saves.total - used(SAVES) - Math.max(...own.filter((j) => diskOf(j) === SAVES).map((j) => j.size!)) * 0.6;
    pc.disks = [pc.disks[0], saves, copies(), fit("cloud google", {}), fit("cloud dropbox", { s3: { kind: "dropbox" } })];
    if (has("old")) pc.behind = 12;
    pcs.push(pc);
    jobs.push(...own);
  }
  set({ pcs, jobs });
}
