import { tidyKept } from "../lib/drill-kept";
import { archiveFrom } from "../lib/archive-plan";
import { phonePick } from "../lib/relay-download";
import { fileStep, phoneFile, phoneStores } from "../lib/relay-files";
import { cardEggs } from "../lib/relay-card";
import { markByFid } from "../lib/relay-mark";
import { eggDetails } from "../lib/relay-egg";
import { phoneRead } from "../lib/relay-read";
import { Body, Controller, Delete, Get, Header, Headers, HttpCode, Param, Post, Put, Query, Req, Res } from "@nestjs/common";
import { forgetCards } from "../lib/file-marks";
import { atLeast, member } from "../lib/login";
import type { Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { pipeline } from "node:stream/promises";
import { fetchIt, grant, nextPiece, prepare, stopPieces } from "../lib/download";
import { changePlace, copyFiles, namesThere, notCopying, stopCopy, storesOf, storesView } from "../lib/copies";
import { asJob, depotOf, forCard } from "../lib/depot-place";
import { carry, downloadCopy } from "../lib/disk-moves";
import { given } from "../lib/lock";
import { afresh } from "../lib/changed";
import { withFolders } from "../lib/end-folders";
import { makeReady } from "../lib/folder";
import { storeFault, storeNotes } from "../lib/store-fault";
import { calledOn, cardStores, refresh } from "../lib/depots";
import { checkDrillRemoval, disableDrill, stopDrill } from "../lib/drill";
import { cancel, RETURNED, start, tryOut } from "../lib/engine";
import { movePlace } from "../lib/place-move";
import { confirmUsual } from "../lib/odd";
import { list } from "../lib/job-list";
import { free, starts } from "../lib/filename";
import { removeFile } from "../lib/remove-file";
import { restoring } from "../lib/restore";
import { cardName, TYPE_NAME } from "../lib/names";
import { FIRST, fileOf } from "../lib/steps";
import { beginLogin, finishLogin } from "../lib/google";
import { beginSignIn, finishSignIn } from "../lib/signin";
import { numbersOf, pageById, pageInOrder } from "../lib/pages";
import { madeBy } from "../lib/shelf-pages";
import type { Span } from "../lib/plan-sums";
import { calendar, calendarDay, history, past, pastDays, reasons, shelf, statistics } from "../lib/plans";
import { offOf } from "../lib/plan-sums";
import { placeTitle } from "../lib/operations";
import { placed, placesOf, titleOf } from "../lib/places";
import { chainView } from "../lib/chain-read";
import { addAct, emptyTrash, read, readHistory, removeHistory, shared, update } from "../lib/store";
import type { Job, JobType } from "../lib/types";
import { asDownload, breakOff, downloadState, liesAt } from "./as-download";
import { addPeer } from "../lib/relay-add";
import { planPeer } from "../lib/relay-plan";
import { explorePeer } from "../lib/relay-explore";
import { phoneTakes } from "../lib/relay-takes";
import { takes } from "../lib/takes";
import { learnWays } from "../lib/ways";
import { wordsOf } from "./words-of";
import { drillOf, wayField, checkPrefix, clash, parseJob, text } from "../lib/validate";

const OK = { ok: true };

// The folders that were typed to save to are made as soon as they are saved. Gives back which ones could not be.
async function foldersFor(id: string) {
  const { jobs, depots = [] } = await read(), job = jobs.find((j) => j.id === id);
  if (!job) return [];
  const others = jobs.filter((j) => j !== job), rootOf = (dest: string, link?: { id: string }) => (link ? depots.find((d) => d.id === link.id)?.dest : dest);
  const all = [...placesOf(job).filter((p) => !p.drive && !p.placeOff), ...(job.method === "sync" ? [] : job.stores ?? []).filter((s) => !storeFault(job, s, others))].map((p) => rootOf(p.dest, p.depot));
  const said = await Promise.all([...new Set(all)].map((dest) => dest && makeReady(dest)));
  return said.flatMap((text) => (text ? [{ text }] : []));
}

// What was changed in the settings, in words.
const PARTS: [string, (keyof Job)[]][] = [
  ["이름", ["name"]],
  ["백업할 곳", ["source", "address", "via", "container", "host", "port", "keyFile", "remotePath", "user", "password", "dbPort", "instance"]],
  ["함께 백업할 것", ["extras"]],
  ["저장할 위치", ["dest", "drive", "depot", "more", "placeOff", "placeId"]],
  ["클라우드 백업 암호", ["lock"]],
  ["영구 저장소", ["stores", "archive"]],
  ["백업 파일 양식", ["method"]],
  ["지운 파일 처리", ["gone", "goneDays"]],
  ["제외할 폴더", ["skip"]],
  ["추가할 폴더", ["also"]],
  ["바뀐 파일만 백업", ["chain"]],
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

async function find(id: string, place?: unknown) {
  const data = await read(), { jobs, depots } = data, depot = forCard(data, id, place) ?? depotOf(depots, id), job = depot ? asJob(depot) : jobs.find((j) => j.id === id); // a store that all can use is connected in the same way
  if (!job) throw new Error("없는 백업");
  if (typeof place === "string" && place.startsWith("copy_") && !depot) throw new Error("저장 위치 저장 필요");
  return job;
}

export async function runNow(id: string, phone?: string, started?: (at: string) => void) {
  const job = await find(id);
  if (job.draft) throw new Error(job.wrong ? `잘못된 설정: ${job.wrong.join(". ")}` : "설정 필요");
  if (job.returned) throw new Error(RETURNED);
  notCopying(id);
  if (restoring(id)) throw new Error("복원 중. 끝난 뒤 가능");
  if (shared.active.has(id)) throw new Error("이미 백업 중");
  if (!shared.updating) await update((d) => {
    if (phone) {
      const who = d.notify?.phone?.list.find((p) => p.relay?.uid === phone);
      if (!who || !d.notify?.phone?.run || !d.jobs.some((j) => j.id === id && !j.draft)) throw new Error("백업 불가");
      addAct(d, job, "지금 백업 누름", "did", `폰 (${who.name})`);
    } else addAct(d, job, "지금 백업 누름");
  }); // before the backup, which can end at once
  if (!(await start(id, false, started))) throw new Error("이미 백업 중");
}

@Controller("api/jobs")
export class JobsController {
  @Get()
  async list() {
    return { jobs: await list() };
  }
  @Get("page")
  async page(@Query("after") after?: string) {
    return pageInOrder(await list(), ({ id }) => id, after);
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
  // `notes`: what is worth knowing and keeps nothing from running. Only a copy store in the folders of the backup itself is refused.
  // Change a backup, only switch it on and off with { enabled }, only its name with { rename }, or only switch its restore drill with { drill: true or false }.
  @Put(":id")
  async change(@Param("id") id: string, @Body() body: Record<string, unknown> = {}) {
    const wrong: string[] = [], lost = new Set<string>(), loose = body.loose === true;
    const privateIds = new Set<string>();
    await withFolders(body, await find(id), (shares, verify) => update((d) => {
      verify(d);
      const left: string[] = [];
      wrong.length = 0;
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
        const cloud = d.cardClouds?.find((s) => s.owner === id && s.key === body.store);
        if (cloud) {
          const before = calledOn(d, cloud), name = text(body.called).slice(0, 40);
          if (!cloud.link) cloud.name = name;
          else if (name) cloud.called = name; // the store itself and the other cards keep theirs
          else delete cloud.called;
          const now = calledOn(d, cloud);
          if (before !== now) addAct(d, old, `영구 저장소 이름 변경 ${before} → ${now}`);
          return;
        }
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
      if (!shares.folders?.size && shared.active.has(id) && !shared.runs.has(id)) throw new Error("백업 파일 정리 중. 끝난 뒤 가능");
      if (body.drill === true) {
        checkDrillRemoval(id);
        const drill = drillOf(body, old);
        delete old.drillRemoved;
        const way = wayField(body, old, old);
        delete old.drillWay;
        Object.assign(old, way);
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
      const input = parseJob({ ...cardStores(d, id, body, shares, loose ? left : undefined), type: old.type }, d.jobs.filter((j) => j.id !== id), old, loose ? wrong : undefined, { ...shares, depots: d.depots ?? [] }, left);
      for (const why of left) lost.add(why);
      checkDrillRemoval(id);
      const job: Job = { ...input, id, enabled: old.enabled, scheduledFrom, ...(old.returned && { returned: old.returned }) };
      const archive = job.method === "sync" ? undefined : archiveFrom(body.stores, [...job.stores ?? [], ...(d.cardClouds ?? []).filter((s) => s.owner === id).map((s) => ({ id: s.key }))].map((s) => s.id), old.archive);
      if (archive) job.archive = archive;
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
      for (const s of d.cardClouds ?? []) if (s.owner === id) privateIds.add(asJob(s).id);
      delete d.trials?.[id];
    }), loose ? lost : undefined);
    if (!(await find(id)).drill) await stopDrill(id);
    if (typeof body.dest === "string" || body.storage !== undefined) void learnWays((one) => one.id === id || privateIds.has(one.id));
    if (!loose) return OK;
    const notes = [...[...lost].map((text) => ({ text })), ...await foldersFor(id), ...storeNotes(await find(id), await read())];
    return { ...OK, ...(wrong.length && { wrong }), ...(notes.length && { notes }) };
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
  async copies(@Param("id") id: string, @Query("has") has?: string) {
    const stores = await storesView(await find(id));
    return { stores: has === "no" ? stores.map(({ has: names, ...store }) => ({ ...store, many: names?.length ?? 0 })) : stores, moveMany: true, overwrite: true };
  }
  // What the folders of a card take up. look=wait: only what is being counted already.
  @Get(":id/takes")
  async takes(@Param("id") id: string, @Query("look") look?: string) {
    const data = await read(), job = data.jobs.find((j) => j.id === id);
    if (!job) throw new Error("없는 백업");
    return { sizes: await takes(job, data, look === "wait") };
  }

  // What one of them has already, in pages.
  @Get(":id/copies/page")
  async copiesPage(@Param("id") id: string, @Query("store") store?: string, @Query("after") after?: string) {
    return pageById(await namesThere(await find(id), store ?? ""), (name) => name, after);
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
  async copyOne(@Req() req: Request, @Param("id") id: string, @Body() body: Record<string, unknown> = {}) {
    if (body.over && !atLeast(member(req), "delete")) throw new Error("삭제 권한 없음");
    await carry(id, wordsOf(body), false);
    return OK;
  }

  @Post(":id/copies/stop")
  @HttpCode(200)
  async stopCopy(@Param("id") id: string) {
    stopCopy(id);
    return OK;
  }

  // Another folder for one of its places, with or without what is kept there. With `share` it can be any place that the settings offer.
  @Post(":id/place")
  @HttpCode(200)
  async place(@Param("id") id: string, @Body() body: Record<string, unknown> = {}) {
    const files = (["move", "copy", "leave"] as const).find((one) => one === body.files);
    if (!files) throw new Error("백업 파일을 옮길지 선택 필요");
    if (body.share === undefined) await changePlace(id, text(body.place), body.dest, files);
    else await movePlace(id, text(body.place), body, files, (form) => this.change(id, form));
    return OK;
  }

  // A pass to fetch a kept backup with. The browser goes there next; for another PC it is fetched in pieces.
  @Post(":id/download")
  @HttpCode(200)
  async download(@Param("id") id: string, @Body() body: Record<string, unknown> = {}) {
    if (body.copyFrom !== undefined) {
      const { job, found } = await downloadCopy(id, text(body.copyFrom), text(body.stored));
      await update((d) => addAct(d, job, `백업 파일 내려받기 ${found.name}`));
      const granted = grant(await given(found, id));
      liesAt(granted.pass, placeTitle((await read()).jobs.find((j) => j.id === id), text(body.copyFrom)));
      return granted;
    }
    const job = await find(id);
    // A scoped request omits the legacy name so an older PC cannot serve another location.
    const scoped = body.place !== undefined;
    const name = text(scoped ? body.main : body.name);
    const entry = name && (await readHistory(id)).find((e) => e.ok && !e.gone && fileOf(e.message) === name &&
      (!scoped || (e.names ? e.names[text(body.place)] : name) === body.stored));
    if (!entry) throw new Error("없는 백업 파일");
    const pass = await prepare(job, entry, name, scoped ? text(body.place) : undefined);
    const only = placesOf(job).length === 1 ? placesOf(job)[0].id : "";
    liesAt(pass.pass, placeTitle(job, scoped ? text(body.place) : only));
    await update((d) => addAct(d, job, `백업 파일 내려받기 ${name}`));
    return pass;
  }

  @Get("download/:pass/status")
  @Header("Cache-Control", "no-store")
  statusOfDownload(@Param("pass") pass: string) {
    return downloadState(pass);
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
    breakOff(pass);
    return OK;
  }

  // Gone for good, from the trash only.
  @Delete(":id/trash")
  async erase(@Param("id") id: string) {
    await update((d) => {
      const found = d.trash?.find((t) => t.job.id === id);
      if (!found) throw new Error("휴지통에 없는 백업");
      d.trash = d.trash!.filter((t) => t !== found);
      forgetCards(d, [id]);
      if (d.cardClouds) d.cardClouds = d.cardClouds.filter((s) => s.owner !== id);
      addAct(d, found.job, "휴지통에서 완전히 삭제");
    });
    await removeHistory(id).catch((e) => console.error("log not removed", e));
    void tidyKept().catch(console.error);
    return OK;
  }

  // All of the trash at once. The backed-up files stay here too.
  @Delete("trash/all")
  async eraseAll() {
    const gone = await update((d) => {
      const all = d.trash ?? [];
      if (all.length) addAct(d, null, `휴지통 비움 (${all.length}개)`);
      d.trash = [];
      forgetCards(d, all.map((t) => t.job.id));
      if (d.cardClouds) d.cardClouds = d.cardClouds.filter((s) => !all.some((t) => t.job.id === s.owner));
      return all.map((t) => t.job.id);
    });
    for (const id of gone) await removeHistory(id).catch((e) => console.error("log not removed", e));
    void tidyKept().catch(console.error);
    return OK;
  }

  @Post(":id/run")
  @HttpCode(200)
  async run(@Param("id") id: string) {
    await runNow(id);
    return OK;
  }

  // Of a card that keeps only what changed: which days cannot be restored.
  @Get(":id/chain")
  async chain(@Param("id") id: string) {
    return chainView(await find(id));
  }

  // The backup that was much smaller than usual is all right: older ones are deleted again from the next one on. at: of that one.
  @Post(":id/usual")
  @HttpCode(200)
  async usual(@Param("id") id: string, @Body() body: Record<string, unknown> = {}) {
    await confirmUsual(id, body.at);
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
    const job = await find(id, body.place), at = text(body.place) || undefined;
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
    return beginSignIn(placed(await find(id, body.place), body.place));
  }

  // Whether the sign-in at OneDrive is done, or the code that Dropbox showed.
  @Post(":id/signed")
  @HttpCode(200)
  async signed(@Param("id") id: string, @Body() body: Record<string, unknown> = {}) {
    return finishSignIn(placed(await find(id, body.place), body.place), text(body.code));
  }

  // Every finished backup of one entry, newest first.
  @Get(":id/log")
  async log(@Param("id") id: string) {
    await find(id);
    return { log: await readHistory(id) };
  }
  // The same in pages.
  @Get(":id/log/page")
  logPage(@Param("id") id: string, @Query("kept") kept?: string, @Query("place") place?: string, @Query("after") after?: string) {
    return history(id, { kept: kept === "yes", place, after });
  }

  // Those that are kept at one place, a part of them.
  @Get(":id/log/shelf")
  logShelf(@Param("id") id: string, @Query("place") place = "", @Query("start") start?: string, @Query("count") count?: string) {
    return shelf(id, place, numbersOf(start, 1)[0] ?? 0, numbersOf(count, 1)[0] ?? 0);
  }

  @Get(":id/log/named")
  named(@Param("id") id: string, @Query("name") name: string | string[] = []) {
    return madeBy(id, [name].flat());
  }

  // What the calendar and the statistics say of all logs together.
  @Get("calendar")
  calendar(@Query() { days, spans, until, first, after, brief, rows }: Record<string, string | undefined> = {}) {
    const of = numbersOf(spans, 200), pairs = Array.from({ length: of.length >> 1 }, (_, i): Span => [of[2 * i], of[2 * i + 1]]);
    return calendar({ rows, edges: numbersOf(days, 500), spans: pairs, until: numbersOf(until, 1)[0] ?? Date.now(), first: numbersOf(first, 1)[0], after, brief: brief === "yes" });
  }
  @Get("calendar/day")
  calendarDay(@Query() { from, to, until, after, ...part }: Record<string, string | undefined> = {}) {
    return calendarDay(numbersOf(from, 1)[0] ?? 0, numbersOf(to, 1)[0] ?? 0, numbersOf(until, 1)[0] ?? Date.now(), after, part);
  }
  // The days there were backups on, and those of one day.
  @Get("past")
  pastDays(@Query("zone") zone?: string, @Query("of") of?: string, @Query("after") after?: string) {
    return pastDays(zone, of, after);
  }
  @Get("past/day")
  past(@Query() { from, to, off, of, after, ...part }: Record<string, string | undefined> = {}) {
    return past(numbersOf(from, 1)[0] ?? 0, numbersOf(to, 1)[0] ?? 0, offOf(off), of, after, part);
  }
  @Post("phone-files")
  @HttpCode(200)
  async phoneFiles(@Req() req: Request, @Body() { owner, body, stores, pc, card }: { owner: string; body: Record<string, unknown>; stores?: boolean; pc: string; card: string }) {
    const who = member(req);
    if (who?.id !== "" || req.headers["x-backup-phone"] !== "read" || !atLeast(who, "edit")) throw new Error("권한 없음");
    if (body?.what === "download" && atLeast(who, "admin") && typeof body.fid === "string") return phoneFile(await read(), body.fid);
    if (body?.what === "download" && atLeast(who, "admin") && typeof body.path === "string") return phonePick(body.path);
    if (stores === true) return phoneStores(await read(), pc, card);
    if (body?.act === "mark") return markByFid(await read(), body);
    if (typeof owner !== "string" || !owner || !body || !atLeast(who, body.act === "copy" && body.overwrite !== true ? "edit" : "delete")) throw new Error("권한 없음");
    return fileStep(body, owner, who.name);
  }

  @Post("phone-explore")
  @HttpCode(200)
  async phoneExplore(@Req() req: Request, @Body() { owner, body }: { owner?: string; body?: Record<string, unknown> } = {}) {
    const who = member(req);
    if (who?.id !== "" || req.headers["x-backup-phone"] !== "read" || !body) throw new Error("권한 없음");
    return explorePeer(body, owner, who.name, (level) => atLeast(who, level));
  }

  // Adding a backup from the phone that is connected with another PC, see relay-add.ts.
  @Post("phone-add")
  @HttpCode(200)
  async phoneAdd(@Req() req: Request, @Body() { body }: { body?: Record<string, unknown> } = {}) {
    const who = member(req);
    if (who?.id !== "" || req.headers["x-backup-phone"] !== "read" || !atLeast(who, "edit") || !body) throw new Error("권한 없음");
    return addPeer(body);
  }

  // When a backup runs, for the phone that is connected with another PC, see relay-plan.ts.
  @Post("phone-plan")
  @HttpCode(200)
  async phonePlan(@Req() req: Request, @Body() { body }: { body?: Record<string, unknown> } = {}) {
    const who = member(req);
    if (who?.id !== "" || req.headers["x-backup-phone"] !== "read" || !atLeast(who, "edit") || !body) throw new Error("권한 없음");
    return planPeer(body);
  }

  @Get("phone-read")
  async phoneRead(@Req() req: Request, @Query() query: Record<string, string>) {
    if (member(req)?.id !== "" || req.headers["x-backup-phone"] !== "read") throw new Error("권한 없음");
    if (query.what === "egg") return eggDetails(await read(), { ...query, index: query.index === undefined ? undefined : Number(query.index) });
    if (query.what === "eggs") return cardEggs(await read(), { ...query, page: Number(query.page), rows: query.rows === undefined ? undefined : Number(query.rows) });
    if (query.what === "takes") return phoneTakes(await read(), { card: query.card, page: Number(query.page), wait: query.wait === "true" });
    const running = query.what === "stats" && query.running === "true";
    const answer = await phoneRead(await read(), { ...query, page: Number(query.page), running, away: Number(query.away ?? 0), rows: query.rows === undefined ? undefined : Number(query.rows), lines: query.lines === undefined ? undefined : query.lines === "stores" ? "stores" : query.lines === "true" });
    return running ? { ...answer, running } : answer;
  }

  @Get("statistics")
  statistics(@Query() { days, since, of, after, rows }: Record<string, string | undefined> = {}) {
    return statistics({ rows, edges: numbersOf(days, 500), since: numbersOf(since, 10), of, after });
  }
  @Get("statistics/reasons")
  reasons(@Query("from") from?: string, @Query("to") to?: string, @Query("of") of?: string, @Query("after") after?: string) {
    return reasons(numbersOf(from, 1)[0] ?? 0, numbersOf(to, 1)[0] ?? 0, of, after);
  }
}
