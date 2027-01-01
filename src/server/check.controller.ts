import { Body, Controller, HttpCode, Post } from "@nestjs/common";
import { buckets, testBucket } from "../lib/bucket";
import { checkShared } from "../lib/check-shared";
import { openFolder, testPath } from "../lib/folder";
import { outside, testHealth, testService } from "../lib/gitea";
import { testClient, testDriveFolder } from "../lib/google";
import { testAddress } from "../lib/perforce";
import { testRemote } from "../lib/remote";
import { asJob, depotOf, forCard } from "../lib/depot-place";
import { placed } from "../lib/places";
import { signsIn } from "../lib/steps";
import { read } from "../lib/store";
import { findCopies } from "../lib/latest";
import { allServices, browse, containers, findServers, holds, makeFolder, present } from "../lib/find";
import { isHeld } from "../lib/held";
import { testHeld } from "../lib/test-held";
import type { CheckUse, Job, JobType } from "../lib/types";
import { storeRoom } from "../lib/room";
import { wayNow } from "../lib/ways";
import { checkPrefix, folder, heldFields, remoteFields, bucketFields, text } from "../lib/validate";

type Question = { depot?: string; sub?: string; room?: boolean; preview?: boolean; value?: unknown; use?: CheckUse; open?: boolean; again?: boolean; job?: string; place?: string; // which of its places
  clientId?: unknown; clientSecret?: unknown; form?: Record<string, unknown> };

// All that can lend a key, and which one it is about: a backup, or a store that all of them can use.
async function known(id?: string, place?: string) {
  const data = await read(), { jobs, depots = [] } = data, depot = (id && forCard(data, id, place)) || depotOf(depots, id);
  return { jobs: [...jobs, ...depots.map(asJob)], found: depot ? asJob(depot) : place?.startsWith("copy_") ? undefined : jobs.find((j) => j.id === id) };
}

@Controller("api/check")
export class CheckController {
  // Tests one setting without saving anything; with open: true it shows the folder or file instead.
  @Post()
  @HttpCode(200)
  async check(@Body() body: Question = {}) {
    if (body.depot) return checkShared(await read(), body);
    if (body.use === "save" && body.room === true && !body.open) return { message: await this.ask(body), room: await storeRoom(folder(body.value, "폴더")) };
    if (body.use !== "drive") return { message: await this.ask(body) };
    const { found } = await known(body.job, body.place), job = found && placed(found, body.place);
    const foundFolder = await testDriveFolder(job, body.value, body.again === true, body.preview === true);
    const way = job && body.again === true ? await wayNow(job, text(body.value), foundFolder) : undefined;
    return { message: "정상", ...(way && { way }) };
  }

  // What can be chosen for a field, so that nobody has to type it: the services of this PC, or the buckets of the keys in the form.
  @Post("choices")
  @HttpCode(200)
  async choices(@Body() body: Question = {}) {
    const { jobs, found } = await known(body.job, body.place), job = found && placed(found, body.place);
    if (body.use === "container") return { choices: await containers(body.form ?? {}) };
    if (body.use === "service") return { choices: await allServices((body.form?.type ?? "folder") as JobType) };
    const s3 = bucketFields({ ...body.form, s3Bucket: "" }, jobs, job?.drive?.s3);
    if (!s3.accessKey || !s3.secretKey || (!s3.region && s3.kind !== "azure")) throw new Error("키 필요");
    return { choices: (await buckets(s3)).map((name) => ({ value: name, text: name })) };
  }

  // The servers that are installed on this PC, with what belongs into their settings.
  @Post("find")
  @HttpCode(200)
  async find(@Body() body: { type?: JobType } = {}) {
    return { found: body.type ? await findServers(body.type) : [] };
  }

  // Which kinds of servers are on this PC.
  @Post("present")
  @HttpCode(200)
  async present() {
    return { types: await present() };
  }

  // The folders of this PC, to choose one instead of typing it.
  @Post("browse")
  @HttpCode(200)
  async browse(@Body() body: { at?: unknown; files?: unknown; after?: unknown; word?: unknown } = {}) {
    return browse(text(body.at) && folder(body.at, "폴더"), body.files === true, typeof body.after === "string" ? body.after : "", text(body.word));
  }

  // A new folder to save to, made where the person is looking.
  @Post("new-folder")
  @HttpCode(200)
  async makeFolder(@Body() body: { at?: unknown; name?: unknown } = {}) {
    return { at: await makeFolder(folder(body.at, "폴더"), body.name) };
  }

  // Which of the folders to leave out are in the folder of the backup.
  @Post("holds")
  @HttpCode(200)
  async holds(@Body() body: { at?: unknown; names?: unknown } = {}) {
    const names = Array.isArray(body.names) ? body.names.filter((n): n is string => typeof n === "string" && !!n.trim()) : [];
    return { found: await holds(folder(body.at, "폴더"), names) };
  }

  // The folders that a Gitea uses outside of its own.
  @Post("outside")
  @HttpCode(200)
  async outside(@Body() body: { source?: unknown; configFile?: unknown } = {}) {
    return { found: await outside(folder(body.source, "Gitea 폴더"), folder(body.configFile, "설정 파일 위치")).catch(() => []) };
  }

  // How many working copies of Git and SVN are in the folder of the backup.
  @Post("copies")
  @HttpCode(200)
  async copies(@Body() body: { at?: unknown } = {}) {
    const all = await findCopies(folder(body.at, "폴더"), [], 3000);
    return { git: all.filter((c) => c.kind === "git").length, svn: all.filter((c) => c.kind === "svn").length, itself: all[0]?.dir === "" };
  }

  private async ask(body: Question): Promise<string> {
    const { value, use } = body;
    const { jobs, found } = await known(body.job, body.place), job = found && placed(found, body.place);
    switch (use) {
      case "folder": case "gitea": case "perforce": case "svn": case "save": case "program": case "p4d": case "svnadmin": case "file":
        return body.open === true ? openFolder(value, use) : testPath(value, use);
      case "sqlite": case "jenkins":
        if (body.open === true) return openFolder(value, "file");
        return testHeld({ type: use, via: "local", source: folder(value, use === "sqlite" ? "파일 위치" : "폴더") } as Job);
      case "service": return testService(value);
      case "address": return testAddress(value);
      case "health": return testHealth(value);
      case "client": return testClient(job, body.clientId, body.clientSecret);
      case "s3": {
        // What is typed in the form now, or the saved settings.
        const s3 = body.form ? bucketFields(body.form, jobs, job?.drive?.s3) : job?.drive?.s3;
        if (s3 && signsIn(s3)) {
          if (!s3.accessKey || !s3.secretKey) throw new Error("연결 후 테스트 가능");
          return testBucket(s3, body.preview === true);
        }
        if (!s3 || (!s3.region && s3.kind !== "azure") || !s3.bucket || !s3.accessKey || !s3.secretKey) throw new Error("저장할 곳과 키 모두 필요");
        return testBucket(s3, body.preview === true);
      }
      case "prefix": {
        const prefix = text(value);
        if (!prefix) throw new Error("백업 파일 이름 필요");
        checkPrefix(prefix, jobs.filter((j) => j !== found));
        return "정상";
      }
      case "remote": {
        // What is typed in the form now, or the saved settings.
        if (!body.form) {
          if (!job) throw new Error("없는 백업");
          if (isHeld(job.type)) return testHeld(job);
          return testRemote(job);
        }
        const type = text(body.form.type);
        if (isHeld(type)) {
          const fields = heldFields(type, body.form, undefined, found);
          if (fields.via === "docker" && !fields.container) throw new Error("컨테이너 이름 필요");
          if (fields.via === "ssh" && (!fields.host || (type === "docker" && !fields.container))) throw new Error(fields.host ? "컨테이너 이름 필요" : "SSH 주소 필요");
          return testHeld({ type, id: "", ...fields, source: text(body.form.source) } as Job);
        }
        const remote = remoteFields(body.form);
        if (remote.via === "docker" ? !remote.container : !remote.host) throw new Error(remote.via === "docker" ? "컨테이너 이름 필요" : "SSH 주소 필요");
        if (!remote.remotePath) throw new Error("서버 안의 위치 필요");
        return testRemote({ type: body.form.type === "gitlab" ? "gitlab" : "forgejo", ...remote });
      }
      default: throw new Error("처리 실패");
    }
  }
}
