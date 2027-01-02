import fs from "node:fs/promises";
import path from "node:path";
import { intactBucket, saveZipToBucket, testBucket } from "./bucket";
import { saveFolderToBucket } from "./bucket-folder";
import { check } from "./cancel";
import { checkDrive, intact, saveToDrive } from "./drive";
import { type How, saveFolderToDrive } from "./drive-folder";
import { type Done, fillForgejo, fillGitlab, fillHeld, fillPerforce, fillServer, type Mark, type Phase, svnOff, whileOff, zipStamp } from "./fill";
import { cloudStart } from "./filename";
import { backupGitea, inTemp } from "./gitea";
import { chained } from "./chain";
import { markOf, nameIt, zipChanged } from "./chain-zip";
import { isHeld } from "./held";
import { PRE } from "./pre";
import { lockZip } from "./lock";
import { cloudName, locks, needsTemp, packsTwice } from "./steps";
import { checkSvn, dump, findRepos, hotcopy } from "./svn";
import { MIRROR } from "./sync";
import { fingerprint, readZip, zipFolder } from "./zip";
import type { Job, RunState } from "./types";

// Backups to a place on the internet: as one file, or as a folder. What has to be made first is made on this PC, so that a server is not off while it is sent.
const also = (note: string) => note && `. ${note}`;
type Last = Pick<RunState, "same" | "count"> | undefined;

export const reachCloud = (job: Job) => (job.drive!.s3 ? testBucket(job.drive!.s3) : checkDrive(job));

// What the original looks like for a backup there; `looks` is its fingerprint.
export function printOf(job: Job, looks: string) {
  const { s3, files, split, splitGb, folder } = job.drive!;
  return [job.method, files, ...(s3 && split ? [splitGb] : []), folder, job.gone, ...(locks(job) ? [`lock ${job.lock!.id}`] : []), looks].join(" ");
}
// Whether the newest backup there is of the same and still whole. When the place cannot be asked, the backup itself says so.
export const isThere = async (job: Job, print: string, last: Last) =>
  last?.same?.print === print && (await (job.drive!.s3 ? intactBucket : intact)(job, last.same.set).catch((e) => { check(); return void console.error("not known whether it is still there", e); }));

export async function sendFolder(job: Job, from: string, phase: Phase, print?: string, how?: How): Promise<Done> {
  const { s3 } = job.drive!;
  const sync = job.method === "sync";
  const fresh = `${cloudStart(job)}${job.pre ? PRE : ""}-${sync ? MIRROR : zipStamp()}`;
  const { note, count, size, changed, gone, set, name = fresh } = await (s3 ? saveFolderToBucket : saveFolderToDrive)(job, from, fresh, phase, how);
  const left = gone ? `, ${job.gone === "delete" ? "지운" : s3 ? "따로 옮긴" : "휴지통으로 옮긴"} 파일 ${gone.toLocaleString("ko-KR")}개` : "";
  return { message: `${name} ${sync ? "폴더를 원본과 같게 맞춤" : `폴더로 ${cloudName(job.drive)}에 저장 완료`} (올린 파일 ${changed.toLocaleString("ko-KR")}개${left})${also(note)}`, size, count, same: print ? { print, set } : undefined };
}

export async function sendZip(job: Job, zip: string, phase: Phase, print?: string): Promise<Done> {
  const cloud = cloudName(job.drive);
  const locked = locks(job), file = locked ? `${zip}.age` : zip;
  // It lies beside the zip until that goes as well, so another cloud of the same backup gets it too.
  if (locked && !(await fs.stat(file).catch(() => null))) {
    const [pass] = job.lock!.passes ?? [];
    if (!pass) throw new Error("클라우드 백업 암호 필요");
    await phase("lock");
    await lockZip(zip, file, pass);
  }
  const name = `${cloudStart(job)}${markOf(job)}-${zipStamp()}.zip${locked ? ".age" : ""}`;
  await nameIt(job, name);
  const { note, count, parts, set } = await (job.drive!.s3 ? saveZipToBucket : saveToDrive)(job, file, name, phase);
  return { message: parts > 1 ? `${name} 파일을 ${parts}개로 나눠 ${cloud}에 저장 완료${also(note)}` : `${name} 파일을 ${cloud}에 저장 완료${also(note)}`, size: (await fs.stat(file)).size, count, same: print ? { print, set } : undefined };
}

// Everything of a server or of SVN, in an empty folder.
export async function makeFolder(job: Job, work: string, phase: Phase, mark: Mark): Promise<How | undefined> {
  const { type, method } = job;
  await fs.mkdir(work);
  if (isHeld(type)) await fillHeld(job, work, phase, mark);
  else if (type === "gitlab") await fillGitlab(job, work, phase, mark);
  else if (type === "svn") {
    await (method === "dump" ? dump : hotcopy)(job.program, job.source, work, phase, svnOff(job, phase, mark));
    if (method === "dump") return;
    // Inside a repository that is still there, a file that is gone would only be in the way.
    const repos = (await findRepos(work)).repos.map((name) => `${name.replaceAll("\\", "/")}/`);
    return { alive: (at) => repos.some((repo) => at.startsWith(repo)) };
  } else if (method === "copy" || method === "sync") await fillServer(job, work, phase, mark);
  else await fillPerforce(job, work, phase, mark);
}

// Such a folder in one file.
export async function pack(job: Job, work: string, zip: string, phase: Phase) {
  await phase("zip");
  const count = await zipFolder(work, zip, [], job.type === "perforce"); // the dumps of SVN are compressed already
  await phase(job.type === "svn" ? "verify" : "compare"); // the checkpoint was the one that was verified
  await readZip(zip, { count });
}

// The original in one file. Gitea has a way of its own: see gitea.ts.
// spots: the places that get it, each as a job of its own.
export async function makeZip(job: Job, zip: string, phase: Phase, mark: Mark, spots = [job]) {
  if (job.type === "forgejo") return fillForgejo(job, zip, phase, mark);
  let count = 0;
  const make = async () => {
    await phase("zip");
    count = chained(job) ? await zipChanged(job, zip, spots) : await zipFolder(job.source, zip, job.skip, job.method === "zip");
  };
  await (job.type === "perforce" ? whileOff(job, phase, mark, make) : make());
  await phase("verify");
  await readZip(zip, { count });
}

export async function runDrive(job: Job, phase: Phase, mark: Mark, last: Last): Promise<Done> {
  const { type } = job;
  if (needsTemp(job) && !job.tempDir) throw new Error("중간 저장 폴더가 비어 있음. 설정 저장 필요");
  await reachCloud(job);
  const { files } = job.drive!;
  let print: string | undefined;
  if (type === "folder" || type === "svn") {
    if (type === "svn") checkSvn(job);
    await phase("same");
    print = printOf(job, await fingerprint(job.source, job.skip ?? []));
    if (!job.pre && (await isThere(job, print, last))) return { message: "바뀐 것이 없어 새로 올리지 않음", count: last!.count, same: last!.same };
  }
  if (type === "folder" && files) return sendFolder(job, job.source, phase, print, { skip: job.skip, live: true });
  if (type === "gitea" && !files) return backupGitea(job, phase, mark, (zip) => sendZip(job, zip, phase));
  return inTemp(job, async (own) => {
    const work = path.join(own, "files"), zip = path.join(own, "backup.zip");
    if (files) return sendFolder(job, work, phase, print, await makeFolder(job, work, phase, mark));
    if (packsTwice(job)) {
      await makeFolder(job, work, phase, mark);
      await pack(job, work, zip, phase);
      await fs.rm(work, { recursive: true, force: true, maxRetries: 3 });
    } else await makeZip(job, zip, phase, mark);
    return sendZip(job, zip, phase, print);
  });
}
