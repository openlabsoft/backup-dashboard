import { randomUUID } from "node:crypto";
import { unlocked } from "./file-marks";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { testBucket } from "./bucket";
import { check, count, sleep } from "./cancel";
import { ask, checkDrive } from "./drive";
import { DRIVE } from "./google";
import { exec, NoSpace } from "./exec";
import { byItself, checkInside, checkSettings, serviceState, testHealth } from "./gitea";
import { exe, windows } from "./platform";
import { partsOf } from "./extra";
import { fetchLatest } from "./latest";
import { answers, checkPerforce } from "./perforce";
import { lookPower, remoteAnswers, testRemote } from "./remote";
import { isMany, spread } from "./places";
import { readDest } from "./marker";
import { unixMay } from "./services";
import { gb, isMade, locks, needsTemp, packsTwice, steps } from "./steps";
import { findRepos } from "./svn";
import type { Job, StepId } from "./types";
import { isOn } from "./containers";
import { isAway, isHeld } from "./held";
import { testHeld } from "./test-held";
import { isRemote } from "./validate";
import { walk } from "./zip";

const SHOWN = 600; // ms: each step stays long enough to be seen

const code = (e: unknown) => (e as NodeJS.ErrnoException).code ?? (e as Error).message;

// The folder itself, or the nearest one above it that is there.
function nearest(dir: string): string {
  for (let at = dir; ; at = path.dirname(at)) {
    if (existsSync(at)) return at;
    if (path.dirname(at) === at) throw new Error(`드라이브나 공유 폴더를 찾을 수 없음: ${at}`);
  }
}

// Really makes a folder with a file in it, and takes it away at once.
export async function writable(dir: string, what: string) {
  const probe = path.join(nearest(dir), `.backup-dashboard-test-${randomUUID().slice(0, 8)}`);
  try {
    await fs.mkdir(probe);
    await fs.writeFile(path.join(probe, "test"), "test");
  } catch (e) {
    throw new Error(`${what}에 쓸 수 없음: ${dir} (${code(e)})`);
  } finally {
    await fs.rm(probe, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

const freeAt = (dir: string) => fs.statfs(nearest(dir)).then((s) => s.bavail * s.bsize);

// How big the original is. `open`: also that every file can be read now, for a folder that nothing is switched off for.
async function measure(job: Job, open: boolean) {
  const files: string[] = [];
  for (const { from } of partsOf(job)) for await (const e of walk(from, job.skip ?? [])) if (!e.folder) files.push(path.join(from, e.name));
  let size = 0;
  const locked: string[] = [];
  for (let i = 0; i < files.length; i += 32) {
    check();
    await Promise.all(files.slice(i, i + 32).map(async (file) => {
      try {
        if (open) await (await fs.open(file, "r")).close();
        const found = await fs.stat(file);
        size += found.size;
      } catch (e) {
        if (code(e) !== "ENOENT") locked.push(`${file} (${code(e)})`); // gone meanwhile is fine
      }
    }));
    count(Math.min(i + 32, files.length), files.length, "files");
  }
  if (locked.length) throw new Error(`읽지 못하는 파일이 ${locked.length.toLocaleString("ko-KR")}개 있음. 다른 프로그램이 쓰고 있거나 권한이 없음: ${locked[0]}`);
  return { size, files: files.length };
}

type Known = { size?: number; full: boolean }; // size: of the last backup; full: the next one goes into an older one, so it needs little room

// Goes through the steps of a backup and looks at each whether it would work. Nothing is switched off, saved or removed.
// `skip` hears of the steps that only a real backup can do. Gives back what to say at the end.
export async function rehearse(job: Job, known: Known, checkPlace: () => Promise<unknown>, phase: (step: StepId) => Promise<void>, skip: (step: StepId) => void): Promise<string> {
  const server = job.type === "perforce" || job.type === "gitea";
  const many = isMany(job), used = spread(job).filter((p) => !p.placeOff), twice = used.some(packsTwice), locked = used.some(locks); // locked: the zip lies there twice
  const work = needsTemp(job) ? job.tempDir! : many ? "" : job.dest; // where the big files are written on this PC; nowhere when a folder goes to Google Drive from where it is
  const notes: string[] = [];
  let heldSaid = "";

  let original: number | undefined; // how big it is, once it was measured
  const cloud = async (one: Job) => {
    if (one.drive!.s3) return testBucket(one.drive!.s3);
    await checkDrive(one);
    const about = await ask(one, `${DRIVE}/about?fields=storageQuota`).then((r) => r.json() as Promise<{ storageQuota?: { limit?: string; usage?: string } }>, (e) => { check(); return void console.error("quota not known", e); });
    const { limit, usage } = about?.storageQuota ?? {};
    if (limit && known.size && Number(limit) - Number(usage) < known.size) notes.push(`구글 드라이브에 남은 용량이 ${gb(Math.max(0, Number(limit) - Number(usage)))}라서 모자랄 수 있음`);
  };
  // One of several places.
  const place = async (one: Job, first: boolean) => {
    if (first && job.type === "folder" && job.method !== "zip") await whole(false);
    if (one.drive) return cloud(one);
    const { snapshots, synced } = await readDest(one), loose = await unlocked(one, snapshots);
    await writable(one.dest, "백업 파일 폴더");
    if (one.method === "sync" ? synced : loose.length >= one.keep && !loose[0].endsWith(".zip")) return; // it goes into an older one
    const need = known.size ?? original, free = await freeAt(one.dest);
    if (need !== undefined && free < need) notes.push(`${one.dest}에 남은 용량(${gb(free)})이 백업 용량(${gb(need)})보다 작아서 모자랄 수 있음`);
  };

  const room = async (need: number | undefined, sure: boolean) => {
    if (!work) return;
    const free = await freeAt(work);
    if (need === undefined || free >= need) return;
    if (sure) throw new NoSpace(`저장할 위치의 용량이 모자람. 필요한 용량 ${gb(need)}, 남은 용량 ${gb(free)}`);
    notes.push(`남은 용량(${gb(free)})이 원본(${gb(need)})보다 작아서 모자랄 수 있음`);
  };
  const whole = async (packed: boolean) => {
    const { size, files } = await measure(job, !server && job.type !== "svn");
    if (!known.full) await room(twice || locked ? size * 2 : size, !packed && !twice && !locked);
    notes.push(`원본은 파일 ${files.toLocaleString("ko-KR")}개, ${gb(size)}`);
    original = size;
  };
  const program = async (args: string[], what: string) => {
    if (!existsSync(job.program)) throw new Error(`${what} 파일이 없음: ${job.program}`);
    const { code: ended, output } = await exec(job.program, args, { timeout: 30000 });
    if (ended !== 0) throw new Error(`${what}이 실행되지 않음. ${output.slice(-200)}`.trim());
  };

  // What is not in here can only be done for real.
  const checks: Partial<Record<StepId, () => Promise<unknown>>> = {
    latest: async () => { const said = await fetchLatest(job.source, job.skip, true); if (said) notes.push(said); },
    look: async () => {
      if (isHeld(job.type)) heldSaid = await testHeld(job);
      else if (isRemote(job.type)) await testRemote(job);
      else if (!(await fs.readdir(job.source).catch((e) => { throw new Error(`원본 폴더를 열 수 없음: ${job.source} (${code(e)})`); })).length && (job.type !== "folder" || job.method === "sync")) throw new Error("원본 폴더가 비어 있음");
      if (job.type === "perforce") await checkPerforce(job);
      if (job.type === "gitea") {
        checkSettings(job);
        if (!byItself(job)) await checkInside(job);
      }
      if (!job.drive && !many) {
        await checkPlace();
        await writable(job.dest, "백업 파일 폴더");
      }
      if (needsTemp(job)) {
        if (!job.tempDir) throw new Error("중간 저장 폴더가 비어 있음. 설정 저장 필요");
        await writable(job.tempDir, "중간 저장 폴더");
      }
    },
    pre: () => whole(false),
    ...(!twice && { zip: () => whole(job.method === "zip") }),
    ...(!server && { copy: () => whole(false) }),
    off: async () => {
      if (isAway(job)) return lookPower(job);
      await serviceState(job.service!);
      if (!windows) return unixMay(job.service!);
      const { output } = await exec("whoami.exe", ["/groups"]);
      if (!/S-1-16-(12288|16384)/.test(output)) throw new Error(`"${job.service}" 서비스를 끄고 켤 권한이 없음. 프로그램을 관리자 권한으로 켜야 함`);
    },
    checkpoint: () => program(["-V"], "퍼포스 서버 프로그램"),
    dump: async () => {
      if (job.type === "gitea") {
        await program(["--version"], "Gitea 실행");
        await room(known.size, true);
      } else if (job.type === "svn") await whole(true);
      else await room(known.size, true); // the server itself was asked in the first step
    },
    answer: async () => {
      if (isAway(job)) return job.container && !(await isOn(job)) ? undefined : remoteAnswers(job);
      if (job.type === "gitea") await testHealth(job.healthUrl);
      else if (!(await answers(job.address))) throw new Error(`퍼포스 서버가 응답하지 않음: ${job.address}`);
    },
    ...(!job.drive && !many && isMade(job) && { put: async () => {
      const need = known.size ?? original, free = await freeAt(job.dest);
      if (need !== undefined && free < need) notes.push(`${job.dest}에 남은 용량(${gb(free)})이 백업 용량(${gb(need)})보다 작아서 모자랄 수 있음`);
    } }),
    drive: () => cloud(job),
    ...(job.type === "folder" && job.drive?.files && !many && { same: () => whole(false) }),
    ...(job.type === "svn" && {
      [job.drive || many ? "same" : "diff"]: async () => {
        await program(["--version", "-q"], exe("svnadmin"));
        const { repos } = await findRepos(job.source);
        if (!repos.length) throw new Error("원본 폴더에 SVN 저장소가 없음");
        for (const [i, repo] of repos.entries()) {
          count(i, repos.length, "repos");
          const { code: ended, output } = await exec(job.program, ["lstxns", path.join(job.source, repo)]);
          if (ended !== 0) throw new Error(`"${repo || path.basename(job.source)}" 저장소를 열 수 없음. ${output.slice(-200)}`);
        }
      },
    }),
  };

  spread(job).forEach((one, i) => { if (many && !one.placeOff) checks[`to${i}`] = () => place(one, !i); });
  for (const { id } of steps(job)) {
    await phase(id);
    const began = Date.now();
    if (checks[id]) await checks[id]();
    else skip(id);
    await sleep(Math.max(0, SHOWN - (Date.now() - began)));
  }
  return ["백업 준비 완료. 저장한 것은 없음", ...(heldSaid && heldSaid !== "정상" ? [heldSaid.replace(/^정상(\.? )?/, "").replace(/^\((.*)\)/, "$1")] : []), ...notes].join(". ");
}
