import fs from "node:fs/promises";
import path from "node:path";
import { storeDir, storesOf } from "./copies";
import { connection } from "./google";
import { type Marker, readDest } from "./marker";
import { placesOf, only, titleOf } from "./places";
import { diskOf } from "./platform";
import type { CardCheck, Lack, Seen } from "./self-types";
import { MARKER } from "./status";
import { alsoOf, cloudName } from "./steps";
import { type Data, readHistory, tempOf } from "./store";
import type { Job } from "./types";
import { clash, isRemote } from "./validate";

// Whether what a card needs is on this PC. Only looks. For a card that came out of the backup of another dashboard, before it may do anything by itself.
const SLOW = 8000;
const inTime = <T>(work: Promise<T>) => Promise.race([work, new Promise<never>((_, no) => { setTimeout(() => no(new Error("응답 없음")), SLOW).unref(); })]);
const kindAt = (at: string) => inTime(fs.stat(at)).then((s) => (s.isDirectory() ? "folder" as const : "file" as const), (e: NodeJS.ErrnoException) => (e.code === "ENOENT" || e.code === "ENOTDIR" ? null : e.code ? `열 수 없음 (${e.code})` : e.message));

async function needed(what: string, at: string, kind: "folder" | "file"): Promise<Seen> {
  const found = await kindAt(at);
  if (found === kind) return { what, at, state: "ok", text: "있음" };
  return { what, at, state: "bad", text: found === null ? (kind === "folder" ? "폴더 없음" : "파일 없음") : found === "file" ? "폴더가 아니라 파일" : found === "folder" ? "파일이 아니라 폴더" : found };
}
// Somewhere to write to is made when it is needed, as long as its disk is there.
async function writable(what: string, at: string): Promise<Seen> {
  const found = await kindAt(at);
  if (found === "folder") return { what, at, state: "ok", text: "있음" };
  if (found === null) return await kindAt(diskOf(at)) === "folder" ? { what, at, state: "note", text: "폴더 없음, 새로 만듦" } : { what, at, state: "bad", text: "드라이브나 공유 폴더 없음" };
  return { what, at, state: "bad", text: found === "file" ? "폴더가 아니라 파일" : found };
}

// made: when the file was; lacks: the passwords that are not in it.
export async function checkCard(job: Job, data: Data, made = data.self?.restored?.made, lacks: Lack[] = data.self?.restored?.lacks ?? []): Promise<CardCheck> {
  const seen: Seen[] = [], put = async (one: Promise<Seen> | Seen) => void seen.push(await one);
  if (job.draft) seen.push({ what: "설정", state: "bad", text: "설정 필요" });
  if (isRemote(job.type)) seen.push({ what: "서버", at: [job.host, job.container].filter(Boolean).join(" ") || undefined, state: "note", text: "백업 테스트로 확인 가능" });
  else if (job.source) await put(needed("원본", job.source, job.type === "sqlite" ? "file" : "folder"));
  for (const also of alsoOf(job)) await put(needed("추가할 폴더", also, "folder"));
  for (const [what, at] of [["서버 프로그램", job.program], ["설정 파일", job.configFile], ["키 파일", job.keyFile]] as const) if (at) await put(needed(what, at, "file"));
  if (job.tools) await put(needed("도구 폴더", job.tools, "folder"));
  if (!job.password && lacks.some((l) => l.of === "card" && l.id === job.id && !l.place)) seen.push({ what: "비밀번호", state: "bad", text: "다시 입력 필요" });
  if (job.lock?.on && !job.lock.passes?.length) seen.push({ what: "클라우드 백업 암호", state: "bad", text: "다시 입력 필요" });

  const others = data.jobs.filter((j) => j.id !== job.id), other = clash(job, others);
  if (other) seen.push({ what: "저장 위치", state: "bad", text: `"${other.name}" 백업 카드와 같은 폴더` });
  const history = await readHistory(job.id), names = new Set(history.flatMap((e) => [e.message, ...Object.values(e.names ?? {})]));
  for (const place of placesOf(job)) {
    if (place.placeOff) continue;
    const what = titleOf(job, place.id);
    if (place.drive) { const on = connection(place.drive) === "ok"; seen.push({ what, at: cloudName(place.drive), state: on ? "ok" : "bad", text: on ? "연결됨" : "다시 연결 필요" }); continue; }
    if (!place.dest) continue;
    const found = await writable(what, place.dest);
    if (found.text === "있음") try {
      // Its own list says which backups there are its own. What is newer than the file, and not in its records, was made by the old PC since then.
      const marked = await inTime(fs.access(path.join(place.dest, MARKER)).then(() => true, () => false)), { snapshots }: Marker = await inTime(readDest(only(job, place)));
      const newer = made ? snapshots.filter((s) => ![...names].some((n) => n.includes(s)) && (timeIn(s) ?? 0) > Date.parse(made)).length : 0;
      if (newer) Object.assign(found, { state: "note", text: `예전 PC가 나중에 만든 백업 ${newer}개 있음` });
      else if (marked) found.text = `이 카드의 백업 ${snapshots.length}개 있음`;
      else if (history.some((e) => e.ok)) Object.assign(found, { state: "note", text: "이 카드의 백업이 없는 폴더" });
    } catch (e) { Object.assign(found, { state: "bad", text: (e as Error).message }); }
    seen.push(found);
  }
  for (const store of storesOf(job.stores)) if (store.dest) await put(writable(store.title, storeDir(job, store)));
  await put(writable("중간 저장 폴더", tempOf(job)));
  if (job.drill?.dir) await put(writable("테스트 폴더", job.drill.dir));
  return { id: job.id, name: job.name, type: job.type, good: !seen.some((s) => s.state === "bad"), seen };
}

// The time in the name of a backup.
function timeIn(name: string) {
  const [, y, mo, d, h, mi, s] = /(\d{4})-?(\d\d)-?(\d\d)[-_](\d\d)(\d\d)(\d\d)(?=(\.zip)?$)/.exec(name) ?? [];
  return y ? new Date(+y, +mo - 1, +d, +h, +mi, +s).getTime() : undefined;
}
