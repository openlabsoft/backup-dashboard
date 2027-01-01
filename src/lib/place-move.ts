import path from "node:path";
import { actor, as } from "./actor";
import { changePlace, type Files, notCopying, putPlace } from "./copies";
import { asJob, freeSub, inside, key, usesOf, within } from "./depot-place";
import { check, problem } from "./end-folders";
import { folderName, folderPath } from "./folder-name";
import { formOf } from "./job-form";
import { overlaps, type Place, placesOf, storeSub, titleOf } from "./places";
import { onlyFiles } from "./steps";
import { addAct, type Data, read, shared, update } from "./store";
import { storePath } from "./store-path";
import { notTop } from "./top";
import type { Depot, In, Job } from "./types";
import { filledPlace, folder, lacking, placeForm, text } from "./validate";

type Fields = Record<string, unknown>;
// What the window asks of a place. Nothing else of the backup can be changed with it.
const ASKED = ["share", "depot", "tail", "tailMode", "tailWas", "tailMatch", "storage", "dest", "upload", "splitGb", "clientId", "clientSecret", "driveFolder", "s3Region", "s3Bucket", "s3Prefix", "s3AccessKey", "s3SecretKey"];
const changed = "저장 위치 변경됨", taken = "이미 사용 중인 폴더";

// The folder of this backup in a store for all: the same answers as in the settings.
function linkTo(d: Data, job: Job, at: Place, depot: Depot, b: Fields, files: Files): In {
  const old = at.depot?.id === depot.id ? at.depot : undefined;
  if (text(b.tailWas) !== (old?.sub ?? "")) throw new Error(changed);
  const manual = b.tailMode === "manual", match = !manual && b.tailMatch === "yes";
  if (old && !old.manual && !manual && !match) return old;
  const all = [...d.jobs, ...(d.trash ?? []).map((t) => t.job)];
  const sub = manual ? folderPath(b.tail) : match ? folderName(b.tail) : freeSub(depot, job, all, [job.source, ...job.also ?? []].filter(Boolean));
  const left = old && old.sub !== sub && files !== "move" ? [{ sub: old.sub }] : [], previous = [...old?.previous ?? [], ...left];
  const link: In = { id: depot.id, sub, ...(manual && { manual: true }), ...(previous.length && { previous }) };
  if (old?.sub === sub) return link;
  if (old?.previous?.some((p) => overlaps(p.sub, sub))) throw new Error(taken);
  // The place that goes is not in its own way.
  const rest = structuredClone(job);
  putPlace(rest, at.id, { dest: "", drive: undefined, depot: undefined });
  check({ ...d, jobs: d.jobs.map((j) => (j.id === job.id ? rest : j)) }, { depot, link, slot: at.id }, job);
  return link;
}

// Another place for one of a backup: of its own, or in a store that all backups can use. Folders take the kept backups along as they are told to; nothing is carried to or from a cloud.
export async function movePlace(id: string, place: string, body: Fields, files: Files, save: (form: Fields) => Promise<unknown>) {
  const d = await read(), job = d.jobs.find((j) => j.id === id);
  if (!job) throw new Error("없는 백업");
  const all = placesOf(job), at = all.find((p) => p.id === place);
  if (!at) throw new Error("없는 저장 위치");
  notCopying(id);
  if (shared.active.has(id)) throw new Error("백업 중에는 저장 위치 변경 불가");
  const isShared = body.share === "yes", depot = isShared ? d.depots?.find((s) => s.id === text(body.depot) && !s.copy) : undefined;
  if (isShared && !depot) throw new Error(text(body.depot) ? "없는 공용 저장소" : "저장소 선택 필요");
  if (depot && usesOf(depot.id, [job]).some((u) => u.place !== place)) throw new Error("한 백업에서 같은 공용 저장소는 한 번만 사용 가능");
  if (depot && lacking(depot)) throw new Error(`공용 저장소 사용 불가. ${lacking(depot)}`);

  if (at.drive || (depot ? depot.drive : text(body.storage) !== "folder")) {
    if (files !== "leave") throw new Error("클라우드는 백업 파일 안 옮기기만 가능");
    const asked = Object.fromEntries(ASKED.flatMap((name) => (body[name] === undefined ? [] : [[name, body[name]]])));
    // A blank would stop the backup until it is filled in: nothing is changed then.
    if (!depot) filledPlace(asked, [...d.jobs, ...(d.depots ?? []).map(asJob)], at.drive, !!onlyFiles(job));
    await save({ ...formOf(job), ...(all[0].id === place && asked), more: all.slice(1).map((p) => ({ id: p.id, ...placeForm(p), ...(p.id === place && asked) })), tailAction: "leave" });
    return;
  }

  let link: In | undefined;
  if (depot) try {
    link = linkTo(d, job, at, depot, body, files);
    if (link.sub.includes("/")) await storePath(depot.dest, link.sub, true);
  } catch (e) {
    const { message } = e as Error;
    throw problem(depot.id, message.startsWith("폴더 이름으로") ? "잘못된 폴더 이름" : message);
  }
  if (!depot) notTop(body.dest, at.depot ? undefined : at.dest);
  const dest = depot ? inside(depot, link!.sub, false).dest : folder(body.dest, "백업 파일 폴더");
  if (key(dest) !== key(at.dest)) {
    const kept = job.stores?.flatMap((s) => (s.dest ? [path.join(s.dest, storeSub(job, s))] : [])).find((one) => within(one, dest));
    if (kept) throw new Error(`영구 저장소와 겹치는 폴더: ${kept}`);
    return changePlace(id, place, dest, files, link);
  }
  if (at.depot?.id === link?.id && !at.depot?.manual === !link?.manual) throw new Error("지금 저장 위치와 같음");
  // The same folder, which only belongs to this backup alone from now on, or to the store.
  await as("", () => update((now) => {
    const mine = now.jobs.find((j) => j.id === id), its = mine && placesOf(mine).find((p) => p.id === place);
    if (!mine || its?.dest !== at.dest || its.drive) throw new Error(changed);
    putPlace(mine, place, { dest: at.dest, drive: undefined, depot: link });
  }));
  await update((now) => addAct(now, job, `저장 위치 변경 완료 ${titleOf(job, place)} → ${at.dest}`, "ok", actor(), { kind: "move" }));
  shared.changed?.();
}
