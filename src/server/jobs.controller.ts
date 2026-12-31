import { Body, Controller, Delete, Get, Header, Headers, HttpCode, Param, Post, Put, Req, Res } from "@nestjs/common";
import { atLeast, member } from "../lib/login";
import type { Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { pipeline } from "node:stream/promises";
import { fetchIt, grant, nextPiece, prepare, stopPieces } from "../lib/download";
import { changePlace, copyFiles, notCopying, stopCopy, storesOf, storesView } from "../lib/copies";
import { asJob, depotOf } from "../lib/depot-place";
import { carry, downloadCopy } from "../lib/disks";
import { afresh } from "../lib/changed";
import { refresh, sharedFor } from "../lib/depots";
import { checkDrillRemoval, disableDrill, stopDrill } from "../lib/drill";
import { cancel, list, start, tryOut } from "../lib/engine";
import { free, starts } from "../lib/filename";
import { removeFile } from "../lib/remove-file";
import { cardName, TYPE_NAME } from "../lib/names";
import { FIRST, fileOf } from "../lib/steps";
import { beginLogin, finishLogin } from "../lib/google";
import { beginSignIn, finishSignIn } from "../lib/signin";
import { placed, placesOf, titleOf } from "../lib/places";
import { addAct, emptyTrash, read, readHistory, removeHistory, shared, update } from "../lib/store";
import type { Job, JobType } from "../lib/types";
import { asDownload, downloadState } from "./as-download";
import { learnWays } from "../lib/ways";
import { wordsOf } from "./words-of";
import { drillOf, checkPrefix, clash, parseJob, text } from "../lib/validate";

const OK = { ok: true };

// What was changed in the settings, in words.
const PARTS: [string, (keyof Job)[]][] = [
  ["이름", ["name"]],
  ["백업할 곳", ["source", "address", "via", "container", "host", "port", "keyFile", "remotePath", "user", "password", "dbPort", "instance"]],
  ["함께 백업할 것", ["extras"]],
  ["저장할 위치", ["dest", "drive", "depot", "more"]],
  ["영구 저장소", ["stores"]],
  ["백업 파일 양식", ["method"]],
  ["지운 파일 처리", ["gone", "goneDays"]],
  ["제외할 폴더", ["skip"]],
  ["추가할 폴더", ["also"]],
  ["깃, SVN 최신으로", ["latest"]],
  ["일정", ["time", "days", "weekdays", "retryMinutes", "wait"]],
  ["백업 파일 최대 보관 개수", ["keep"]],
  ["복원 훈련", ["drill"]],
  ["서버 설정", ["program", "tools", "service", "configFile", "healthUrl", "prefix", "tempDir"]],
];
function changes(old: Job, job: Job) {
  const same = (key: keyof Job) => JSON.stringify(old[key] ?? "") === JSON.stringify(job[key] ?? "");
  const parts = PARTS.filter(([, keys]) => !keys.every(same)).map(([word]) => word);
  if (old.draft && !job.draft) return "설정 완료";
  return parts.length ? `설정 변경 (${parts.join(", ")})` : "";
}

async function find(id: string) {
  const { jobs, depots } = await read(), depot = depotOf(depots, id), job = depot ? asJob(depot) : jobs.find((j) => j.id === id); // a store that all can use is connected in the same way
  if (!job) throw new Error("없는 백업");
  return job;
}

@Controller("api/jobs")
export class JobsController {
  @Get()
  async list() {
    return { jobs: await list() };
  }

  @Post()
  @HttpCode(200)
  async add(@Body() body: Record<string, unknown> = {}) {
    const type = body.type as JobType;
    if (!Object.hasOwn(TYPE_NAME, type)) throw new Error("백업 종류 필요");
    const id = randomUUID();
    await update((d) => {
      const all = [...d.jobs, ...(d.trash ?? []).map((t) => t.job)]; // out of the trash it wants its name back
      const name = cardName(type, all);
      addAct(d, { id, name }, "새로 추가");
      d.jobs.push({ type, name, prefix: free(FIRST[type], [...starts(all).values()]), source: "", address: "", program: "", dest: "", days: 0, keep: 0, draft: true, id, enabled: true });
    });
    return { id };
  }

  // What the page saves is kept even when something in it is wrong (`loose`): the answer tells what, and the backup cannot run until it is put right.
  // Change a backup, only switch it on and off with { enabled }, only its name with { rename }, or only switch its restore drill with { drill: true or false }.
  @Put(":id")
  async change(@Param("id") id: string, @Body() body: Record<string, unknown> = {}) {
    const wrong: string[] = [];
    const shares = await sharedFor(body, await find(id));
    await update((d) => {
      const i = d.jobs.findIndex((j) => j.id === id);
      if (i < 0) throw new Error("없는 백업");
      const old = d.jobs[i];
      const scheduledFrom = new Date().toISOString();
      if (typeof body.enabled === "boolean") {
        if (old.enabled !== body.enabled) addAct(d, old, `자동 백업을 ${body.enabled ? "켜짐" : "꺼짐"}.`);
        Object.assign(old, { enabled: body.enabled, scheduledFrom });
        return;
      }
      if (body.drill === false) {
        if (old.drill) addAct(d, old, "복원 훈련 취소");
        disableDrill(old);
        return;
      }
      if (typeof body.called === "string" && body.store !== undefined) {
        const at = old.stores?.findIndex((s) => s.id === text(body.store)) ?? -1;
        if (at < 0) throw new Error("없는 영구 저장소");
        const before = storesOf(old.stores)[at].title;
        old.stores![at].name = text(body.called).slice(0, 40);
        const now = storesOf(old.stores)[at].title;
        if (before !== now) addAct(d, old, `영구 저장소 이름 변경 ${before} → ${now}`);
        return;
      }
      if (typeof body.called === "string") {
        const at = placesOf(old).find((p) => p.id === text(body.place)), name = text(body.called).slice(0, 40);
        if (!at) throw new Error("없는 저장 위치");
        const before = titleOf(old, at.id);
        old.called = Object.fromEntries(Object.entries({ ...old.called, [at.id]: name }).filter(([key, value]) => value && placesOf(old).some((p) => p.id === key)));
        if (before !== titleOf(old, at.id)) addAct(d, old, `저장 위치 이름 변경 ${before} → ${titleOf(old, at.id)}`);
        return;
      }
      notCopying(id);
      if (shared.active.has(id) && !shared.runs.has(id)) throw new Error("백업 파일 정리 중. 끝난 뒤 가능");
      if (body.drill === true) {
        checkDrillRemoval(id);
        const drill = drillOf(body, old);
        delete old.drillRemoved;
        if (!old.drill) addAct(d, old, "복원 훈련 켜짐");
        const since = old.drill ? old.drill.since : scheduledFrom;
        delete old.drillDir;
        old.drill = { ...drill, ...(since && { since }) };
        return;
      }
      if (body.rename !== undefined) {
        const name = text(body.rename).slice(0, 80);
        if (!name) throw new Error("이름 필요");
        if (name === old.name) return;
        addAct(d, { ...old, name }, `이름 변경 (전에는 ${old.name})`);
        // Files in a cloud that are still called after the backup keep the name they have.
        Object.assign(old, { name, ...(old.drive && old.prefix === undefined && { prefix: starts(d.jobs).get(id) }) });
        return;
      }
      const input = parseJob({ ...body, type: old.type }, d.jobs.filter((j) => j.id !== id), old, body.loose === true ? wrong : undefined, { ...shares, depots: d.depots ?? [] });
      checkDrillRemoval(id);
      const job: Job = { ...input, id, enabled: old.enabled, scheduledFrom };
      if (!job.drill && (old.drill || old.drillDir !== undefined)) job.drillDir = old.drill?.dir ?? old.drillDir;
      if (!job.drill && old.drillRemoved) job.drillRemoved = true;
      if (job.drill) { const since = old.drill ? old.drill.since : scheduledFrom; if (since) job.drill.since = since; }
      // The one that runs goes on with the settings it began with. These count from the next one on.
      const run = shared.runs.get(id), state = d.state[id];
      if (run?.trial && run.begun) run.stale = true;
      if (run?.job && state?.status === "running") state.ran ??= run.job;
      else afresh(d, id, old, job);
      const what = changes(old, job);
      if (what) addAct(d, job, what);
      d.jobs[i] = job;
      delete d.trials?.[id];
    });
    if (!(await find(id)).drill) await stopDrill(id);
    if (typeof body.dest === "string" || body.storage !== undefined) void learnWays((one) => one.id === id);
    return { ...OK, ...(wrong.length && { wrong }) };
  }

  // Into the trash, with its settings and log. The backed-up files stay where they are.
  @Delete(":id")
  async remove(@Param("id") id: string) {
    await update((d) => {
      notCopying(id);
      if (shared.active.has(id)) throw new Error("백업 중에는 삭제 불가");
      const job = d.jobs.find((j) => j.id === id);
      if (!job) throw new Error("없는 백업");
      addAct(d, job, "삭제해서 휴지통으로 이동");
      d.trash = [{ job, state: d.state[id], log: d.logs?.[id], at: new Date().toISOString() }, ...(d.trash ?? [])];
      d.jobs = d.jobs.filter((j) => j.id !== id);
      delete d.state[id];
      delete d.logs?.[id];
      delete d.trials?.[id];
    });
    await stopDrill(id);
    await emptyTrash();
    return OK;
  }

  // Out of the trash, as it was. Its place can have been given to another backup in the meantime.
  @Post(":id/restore")
  @HttpCode(200)
  async restore(@Param("id") id: string) {
    await update((d) => {
      const found = d.trash?.find((t) => t.job.id === id);
      if (!found) throw new Error("휴지통에 없는 백업");
      const { job, state, log } = found;
      const other = clash(job, d.jobs);
      if (other) throw new Error(`"${other.name}" 백업이 같은 저장할 위치를 쓰고 있어 복구 불가`);
      if (job.prefix) checkPrefix(job.prefix, d.jobs);
      refresh(d, job);
      d.jobs.push({ ...job, scheduledFrom: new Date().toISOString() });
      if (state) d.state[id] = state;
      if (log) (d.logs ??= {})[id] = log;
      d.trash = d.trash!.filter((t) => t !== found);
      addAct(d, job, "휴지통에서 복구");
    });
    return OK;
  }

  // One kept backup, with its files, for good. Only one that is in the log can be named.
  @Delete(":id/files")
  async file(@Param("id") id: string, @Body() body: Record<string, unknown> = {}) {
    await find(id);
    const name = text(body.name);
    const entry = name && (await readHistory(id)).find((e) => e.ok && !e.gone && fileOf(e.message) === name);
    if (!entry) throw new Error("없는 백업 파일");
    await removeFile(id, entry, name);
    return OK;
  }

  // Where kept backups can be copied to, and copying them there.
  @Get(":id/copies")
  async copies(@Param("id") id: string) {
    return { stores: await storesView(await find(id)), moveMany: true, overwrite: true };
  }

  @Post(":id/copies")
  @HttpCode(200)
  async copy(@Req() req: Request, @Param("id") id: string, @Body() body: Record<string, unknown> = {}) {
    if (body.overwrite === true && !atLeast(member(req), "delete")) throw new Error("삭제 권한 없음");
    await copyFiles(id, Array.isArray(body.names) ? body.names.map(text).filter(Boolean) : [], text(body.store), body.overwrite === true);
    return OK;
  }

  // One of them from the very place where it is, to any copy store. To move it see disks.controller.ts.
  @Post(":id/copies/one")
  @HttpCode(200)
  async copyOne(@Param("id") id: string, @Body() body: Record<string, unknown> = {}) {
    await carry(id, wordsOf(body), false);
    return OK;
  }

  @Post(":id/copies/stop")
  @HttpCode(200)
  async stopCopy(@Param("id") id: string) {
    stopCopy(id);
    return OK;
  }

  // Another folder for one of its places, with or without what is kept there.
  @Post(":id/place")
  @HttpCode(200)
  async place(@Param("id") id: string, @Body() body: Record<string, unknown> = {}) {
    const files = (["move", "copy", "leave"] as const).find((one) => one === body.files);
    if (!files) throw new Error("백업 파일을 옮길지 선택 필요");
    await changePlace(id, text(body.place), body.dest, files);
    return OK;
  }

  // A pass to fetch a kept backup with. The browser goes there next; for another PC it is fetched in pieces.
  @Post(":id/download")
  @HttpCode(200)
  async download(@Param("id") id: string, @Body() body: Record<string, unknown> = {}) {
    if (body.copyFrom !== undefined) {
      const { job, found } = await downloadCopy(id, text(body.copyFrom), text(body.stored));
      await update((d) => addAct(d, job, `백업 파일 내려받기 ${found.name}`));
      return grant(found);
    }
    const job = await find(id);
    // A scoped request omits the legacy name so an older PC cannot serve another location.
    const scoped = body.place !== undefined;
    const name = text(scoped ? body.main : body.name);
    const entry = name && (await readHistory(id)).find((e) => e.ok && !e.gone && fileOf(e.message) === name &&
      (!scoped || (e.names ? e.names[text(body.place)] : name) === body.stored));
    if (!entry) throw new Error("없는 백업 파일");
    const pass = await prepare(job, entry, name, scoped ? text(body.place) : undefined);
    await update((d) => addAct(d, job, `백업 파일 내려받기 ${name}`));
    return pass;
  }

  @Get("download/:pass/status")
  @Header("Cache-Control", "no-store")
  statusOfDownload(@Param("pass") pass: string) {
    return { state: downloadState(pass) };
  }

  @Get("download/:pass")
  async give(@Param("pass") pass: string, @Res() res: Response) {
    const { name, size, from } = fetchIt(pass);
    asDownload(res, pass, name, size);
    await pipeline(from, res).catch((e) => { console.error("download broke off", e); res.destroy(); });
  }

  @Post("download/:pass/next")
  @HttpCode(200)
  async piece(@Param("pass") pass: string) {
    return nextPiece(pass);
  }

  @Post("download/:pass/stop")
  @HttpCode(200)
  stop(@Param("pass") pass: string) {
    stopPieces(pass);
    return OK;
  }

  // Gone for good, from the trash only.
  @Delete(":id/trash")
  async erase(@Param("id") id: string) {
    await update((d) => {
      const found = d.trash?.find((t) => t.job.id === id);
      if (!found) throw new Error("휴지통에 없는 백업");
      d.trash = d.trash!.filter((t) => t !== found);
      addAct(d, found.job, "휴지통에서 완전히 삭제");
    });
    await removeHistory(id).catch((e) => console.error("log not removed", e));
    return OK;
  }

  // All of the trash at once. The backed-up files stay here too.
  @Delete("trash/all")
  async eraseAll() {
    const gone = await update((d) => {
      const all = d.trash ?? [];
      if (all.length) addAct(d, null, `휴지통 비움 (${all.length}개)`);
      d.trash = [];
      return all.map((t) => t.job.id);
    });
    for (const id of gone) await removeHistory(id).catch((e) => console.error("log not removed", e));
    return OK;
  }

  @Post(":id/run")
  @HttpCode(200)
  async run(@Param("id") id: string) {
    const job = await find(id);
    if (job.draft) throw new Error(job.wrong ? `잘못된 설정: ${job.wrong.join(". ")}` : "설정 필요");
    notCopying(id);
    if (shared.active.has(id)) throw new Error("이미 백업 중");
    if (!shared.updating) await update((d) => addAct(d, job, "지금 백업 누름")); // before the backup, which can end at once
    if (!(await start(id))) throw new Error("이미 백업 중");
    return OK;
  }

  // Goes through the steps without saving anything.
  @Post(":id/try")
  @HttpCode(200)
  async try(@Param("id") id: string) {
    const job = await find(id);
    if (job.draft) throw new Error(job.wrong ? `잘못된 설정: ${job.wrong.join(". ")}` : "설정 필요");
    notCopying(id);
    if (!tryOut(id)) throw new Error("이미 백업 중");
    return OK;
  }

  @Post(":id/cancel")
  @HttpCode(200)
  async cancel(@Param("id") id: string) {
    const job = await find(id);
    if (shared.runs.has(id) && !shared.runs.get(id)!.abort.signal.aborted && !shared.runs.get(id)!.final) await update((d) => addAct(d, job, "취소 누름"));
    await cancel(id);
    return OK;
  }

  // The address of Google's sign-in.
  @Post(":id/connect")
  @HttpCode(200)
  async connect(@Param("id") id: string, @Headers("host") host: string, @Body() body: Record<string, unknown> = {}) {
    const job = await find(id), at = text(body.place) || undefined;
    const port = text(body.port); // of the PC in front of the person, when that is another one
    const clientId = text(body.clientId);
    return { url: beginLogin(placed(job, at), at, /^\d{1,5}$/.test(port) ? port : host.split(":")[1] ?? "80", clientId ? { clientId, clientSecret: text(body.clientSecret) } : undefined) };
  }

  // What Google said there.
  @Post("connected")
  @HttpCode(200)
  async connected(@Body() body: Record<string, unknown> = {}) {
    await finishLogin(new URLSearchParams(text(body.query)));
    return OK;
  }

  // Where to sign in at OneDrive or Dropbox. Unlike for Google it does not matter from which device.
  @Post(":id/signin")
  @HttpCode(200)
  async signin(@Param("id") id: string, @Body() body: Record<string, unknown> = {}) {
    return beginSignIn(placed(await find(id), body.place));
  }

  // Whether the sign-in at OneDrive is done, or the code that Dropbox showed.
  @Post(":id/signed")
  @HttpCode(200)
  async signed(@Param("id") id: string, @Body() body: Record<string, unknown> = {}) {
    return finishSignIn(placed(await find(id), body.place), text(body.code));
  }

  // Every finished backup of one entry, newest first.
  @Get(":id/log")
  async log(@Param("id") id: string) {
    await find(id);
    return { log: await readHistory(id) };
  }
}
