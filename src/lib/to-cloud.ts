import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { intactBucket, saveZipToBucket, testBucket } from "./bucket";
import { saveFolderToBucket } from "./bucket-folder";
import { check } from "./cancel";
import { checkDrive, intact, saveToDrive } from "./drive";
import { saveFolderToDrive } from "./drive-folder";
import { type Done, fillForgejo, fillGitlab, fillPerforce, fillServer, type Mark, type Phase, whileOff, zipStamp } from "./fill";
import { backupGitea, inTemp } from "./gitea";
import { cloudName, needsTemp } from "./steps";
import { read } from "./store";
import { dump, findRepos, hotcopy } from "./svn";
import { MIRROR } from "./sync";
import { fingerprint, readZip, zipFolder } from "./zip";
import { exe } from "./platform";
import type { Job } from "./types";

// Backups to a place on the internet.
// What it is called in Google Drive: many backups can share one folder there, so each goes by its own name.
const driveName = (job: Job) => (job.type === "gitea" ? job.prefix ?? "gitea" : job.name.replace(/[\\/:*?"<>|\x00-\x1f]/g, " ").trim() || job.type);

// Everything that goes to Google Drive: as one file, or as a folder. What has to be made first is made on this PC, so that a server is not off while it is sent.
export async function runDrive(job: Job, phase: Phase, mark: Mark): Promise<Done> {
  const { type, method } = job;
  if (needsTemp(job) && !job.tempDir) throw new Error("중간 저장 폴더가 비어 있습니다. 설정을 다시 저장하세요.");
  const { s3 } = job.drive!;
  const cloud = cloudName(job.drive);
  await (s3 ? testBucket(s3) : checkDrive(job));
  const sync = method === "sync";
  const { files, folder } = job.drive!;

  let print: string | undefined;
  if (type === "folder" || type === "svn") {
    if (type === "svn" && !existsSync(job.program)) throw new Error(`${exe("svnadmin")}가 없습니다: ${job.program}`);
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
