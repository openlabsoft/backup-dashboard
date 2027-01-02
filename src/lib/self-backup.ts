import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID, scrypt } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";
import { actor, as } from "./actor";
import { notCopying } from "./copies";
import { drilling } from "./drill";
import { limitsNow } from "./limits";
import { addStored, storedText } from "./stored-log";
import { parseSpeed } from "./speed";
import { speedNow } from "./upload-speed";
import { learn, log } from "./log";
import { TYPE_NAME } from "./names";
import { placesOf } from "./places";
import { checkCard } from "./self-check";
import type { CardCheck, Lack, OpenedView, Origin, PreviewView } from "./self-types";
import { cloudName } from "./steps";
import { addAct, type Data, dataDir, read, readHistory, replace, shared, update } from "./store";
import type { Act, Drive, Job, NotifySettings, RunState } from "./types";
import { running } from "./version";

// The backup of the dashboard itself: its cards, stores, settings and what it wrote down, in one file. Out of it another PC gets the same cards after this one is gone.
// The passwords and connections are never in it as they are: they are left out, or locked with a password that is written down nowhere.
// What belongs to this very PC is not in it: who may sign in, the other PCs, the phones and how they are reached. So the old PC and the new one never pass for each other.
// Cards that come out of it do nothing by themselves until somebody looked at their folders here: see `returned` in types.ts and self-check.ts.
const KIND = "backup-dashboard-settings", FORMAT = 1;
const KEPT = ["outSince", "removedTests", "records", "jobs", "ways", "state", "usual", "archived", "logs", "limits", "speed", "depots", "cardClouds", "guests", "outs", "autoDrillsReset", "storesMoved", "depotsSplit"] as const;
const BIGGEST = 1024 ** 3; // unpacked
export const SHORTEST = 8; // letters of the password
const BEFORE = 5; // of those that are put aside before something is restored
export const ENDING = ".json.gz";

type Lock = { salt: string; iv: string; tag: string; data: string };
type File = { kind: string; format: number; version: number | null; made: string; from: Origin; sum: string; lock?: Lock; body: string };
type Body = { data: Partial<Data>; notify?: NotifySettings; lacks: Lack[]; history: Record<string, string>; acts: string; drills: string; stored?: string }; // stored: see stored-log.ts
type Secrets = Record<string, Record<string, string>>; // by keyOf, then by its name in the settings
export type Parcel = Omit<File, "body"> & { body: Body; secrets?: Secrets };

const zip = promisify(gzip), unzip = promisify(gunzip);
const sumOf = (text: string) => createHash("sha256").update(text).digest("hex");
const keyFrom = (password: string, salt: Buffer) => new Promise<Buffer>((done, no) => scrypt(password.normalize("NFC"), salt, 32, { N: 2 ** 16, r: 8, p: 1, maxmem: 2 ** 27 }, (e, key) => (e ? no(e) : done(key))));
export const stampOf = (at: Date) => { const two = (n: number) => String(n).padStart(2, "0"); return `${at.getFullYear()}${two(at.getMonth() + 1)}${two(at.getDate())}-${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}`; };
export const nameOf = (at: string) => `backup-dashboard-settings_${os.hostname().replace(/[^\p{L}\p{N}_-]+/gu, "-").slice(0, 40)}_${stampOf(new Date(at))}${ENDING}`;

// Which dashboard this is. Made the first time it is asked for, and never taken over from a file.
export async function here(): Promise<Origin> {
  const id = (await read()).self?.id ?? await update((d) => (d.self ??= { id: randomUUID() }).id);
  return { id, name: os.hostname() };
}

// ---- Where a secret is

type Spot = { lack: Lack; box: Record<string, unknown>; keys: string[]; like: unknown }; // like: what it is the secret of: the same one fits only there
export const LOCK = "lock"; // stands where the place of a card does: for the password of what goes to its clouds
const keyOf = ({ of, id, place = "" }: Lack) => `${of} ${id} ${place}`;
const WAYS = { kakao: ["카카오톡 연결", "restKey", "clientSecret", "refreshToken"], mail: ["메일 비밀번호", "password"], telegram: ["텔레그램 봇 토큰", "token"], slack: ["슬랙 주소", "url"], discord: ["디스코드 주소", "url"], teams: ["팀즈 주소", "url"], webhook: ["웹훅 주소", "url"] } as const;

// The passwords for a cloud are a list. Here they are one text, as every other secret is.
const asText = (lock: object) => new Proxy(lock as Record<string, unknown>, {
  get: (its, key) => { const one = Reflect.get(its, key) as unknown; return key === "passes" ? (Array.isArray(one) && one.length ? JSON.stringify(one) : undefined) : one; },
  set: (its, key, value) => Reflect.set(its, key, key === "passes" ? JSON.parse(String(value)) : value),
});

export function spotsOf(data: Pick<Partial<Data>, "jobs" | "depots" | "cardClouds">, notify?: NotifySettings): Spot[] {
  const all: Spot[] = [], put = (lack: Lack, box: object, keys: string[], like: unknown) => void all.push({ lack, box: box as Record<string, unknown>, keys, like });
  const cloud = (lack: Omit<Lack, "what">, drive?: Drive) => {
    if (!drive) return;
    const what = `${cloudName(drive)} 계정 연결`, { s3 } = drive;
    if (s3) put({ ...lack, what }, s3, ["secretKey"], [s3.kind, s3.region, s3.bucket, s3.accessKey]);
    else put({ ...lack, what }, drive, ["clientSecret", "refreshToken"], [drive.clientId, drive.folder]);
  };
  for (const job of data.jobs ?? []) {
    put({ of: "card", id: job.id, name: job.name, what: "비밀번호" }, job, ["password"], [job.type, job.via, job.host, job.container, job.instance, job.user]);
    if (job.lock && (job.lock.on || job.lock.passes?.length)) put({ of: "card", id: job.id, place: LOCK, name: job.name, what: "클라우드 백업 암호" }, asText(job.lock), ["passes"], job.lock.id);
    for (const { id: place, drive } of placesOf(job)) cloud({ of: "card", id: job.id, place, name: job.name }, drive);
  }
  for (const depot of data.depots ?? []) cloud({ of: "store", id: depot.id, name: depot.name }, depot.drive);
  for (const own of data.cardClouds ?? []) cloud({ of: "card", id: own.owner, place: own.id, name: data.jobs?.find((j) => j.id === own.owner)?.name ?? own.name }, own.drive);
  for (const [way, [what, ...keys]] of Object.entries(WAYS)) { const its = notify?.[way as keyof typeof WAYS]; if (its) put({ of: "notify", id: way, name: "알림", what }, its, keys, way); }
  return all;
}
const has = ({ box, keys }: Spot) => keys.some((key) => typeof box[key] === "string" && box[key]);
// The place of a card that lies in a store for all has the connection of that store: it is entered there.
const isOwn = ({ lack }: Spot, jobs: Job[] = []) => lack.of !== "card" || !lack.place || !jobs.some((j) => j.id === lack.id && placesOf(j).some((p) => p.id === lack.place && p.depot));
export const lacking = (data: Partial<Data>, notify: NotifySettings | undefined, wanted: Lack[]) => {
  const there = new Map(spotsOf(data, notify).map((s) => [keyOf(s.lack), s]));
  return wanted.filter((lack) => { const spot = there.get(keyOf(lack)); return spot && !has(spot); });
};

// Whatever is called like a secret and was not known above does not get into the file either.
const SECRET = /^(password|clientSecret|refreshToken|secretKey|privateKey|token|restKey|secret|hash|salt)$/;
function scrub(value: unknown) {
  if (Array.isArray(value)) value.forEach(scrub);
  else if (value && typeof value === "object") for (const [key, one] of Object.entries(value)) if ((typeof one === "string" && SECRET.test(key)) || key === "passes") delete (value as Record<string, unknown>)[key]; else scrub(one);
}

// ---- Making one

// What was under way is not in it: on another PC nothing of that goes on.
function calm(its: RunState): RunState {
  const state = { ...its };
  for (const key of ["phase", "step", "stoppedService", "ran", "round", "short"] as const) delete state[key];
  return state.status === "running" ? { ...state, status: state.lastSuccess ? "ok" : "cancelled" } : state;
}
const historyAt = (id: string) => path.join(dataDir, "history", `${id}.jsonl`);
const textOf = (at: string) => fs.readFile(at, "utf8").catch((e: NodeJS.ErrnoException) => { if (e.code === "ENOENT") return ""; throw new Error(`로그를 읽을 수 없음. (${e.code})`); });

export async function makeSelf(password = ""): Promise<{ name: string; made: string; bytes: Buffer }> {
  if (password && password.length < SHORTEST) throw new Error(`암호는 ${SHORTEST}자 이상 필요`);
  const from = await here(), version = (await running)?.number ?? null, made = new Date().toISOString();
  // While nothing else is saved, so that the cards and their records belong together.
  const taken = shared.lock.then(async () => {
    const all = await read(), history: Body["history"] = {};
    for (const { id } of all.jobs) { const text = await textOf(historyAt(id)); if (text) history[id] = text; }
    return { all, history, acts: await textOf(historyAt("activity")), drills: await textOf(historyAt("drills")), stored: await storedText() };
  });
  shared.lock = taken.catch(() => {});
  const { all, ...records } = await taken;
  const data: Partial<Data> = structuredClone(Object.fromEntries(KEPT.flatMap((key) => (all[key] === undefined ? [] : [[key, all[key]]]))));
  for (const job of data.jobs ?? []) delete job.returned;
  data.state = Object.fromEntries(Object.entries(data.state ?? {}).map(([id, state]) => [id, calm(state)]));
  const notify = structuredClone(all.notify ?? {});
  delete notify.phone;
  const secrets: Secrets = {}, lacks: Lack[] = [], long: string[] = [];
  for (const spot of spotsOf(data, notify)) {
    if (!has(spot)) continue;
    const mine: Record<string, string> = {};
    for (const key of spot.keys) { const value = spot.box[key]; if (typeof value === "string" && value) { mine[key] = value; for (const one of key === "passes" ? JSON.parse(value) as string[] : [value]) if (one.length > 11) long.push(one); } delete spot.box[key]; }
    secrets[keyOf(spot.lack)] = mine;
    if (isOwn(spot, data.jobs) && !(spot.lack.place === LOCK && !spot.box.on)) lacks.push(spot.lack); // switched off it is only for what was made before
  }
  scrub(data);
  scrub(notify);
  let body = JSON.stringify({ data, notify, lacks, ...records } satisfies Body);
  for (const one of long) for (const way of new Set([one, encodeURIComponent(one), JSON.stringify(one).slice(1, -1)])) body = body.replaceAll(way, "***"); // where a server had put one into a message
  const sum = sumOf(body), file: File = { kind: KIND, format: FORMAT, version, made, from, sum, body };
  if (password) {
    const salt = randomBytes(16), iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", await keyFrom(password, salt), iv).setAAD(Buffer.from(sum));
    const locked = Buffer.concat([cipher.update(JSON.stringify(secrets), "utf8"), cipher.final()]);
    file.lock = { salt: salt.toString("base64"), iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), data: locked.toString("base64") };
  }
  return { name: nameOf(made), made, bytes: await zip(JSON.stringify(file)) };
}

// ---- Opening one

const SAFE = /^[\w-]{1,80}$/; // files are called after it
export async function openSelf(bytes: Buffer): Promise<Parcel> {
  const wrong = new Error("대시보드 백업 파일이 아니거나 손상된 파일");
  const text = await unzip(bytes, { maxOutputLength: BIGGEST }).then((b) => b.toString("utf8"), () => { throw wrong; });
  let file: File, body: Body;
  try { file = JSON.parse(text) as File; } catch { throw wrong; }
  if (file?.kind !== KIND || typeof file.body !== "string") throw wrong;
  if (!(file.format <= FORMAT)) throw new Error("더 새 버전의 대시보드에서 만든 파일. 버전업한 뒤 가능");
  if (sumOf(file.body) !== file.sum) throw wrong;
  try { body = JSON.parse(file.body) as Body; } catch { throw wrong; }
  const { jobs, depots = [], cardClouds = [] } = body.data ?? {};
  const known = Array.isArray(jobs) && jobs.every((j) => j && SAFE.test(j.id) && Object.hasOwn(TYPE_NAME, j.type) && typeof j.name === "string" && typeof j.dest === "string");
  if (!known || ![depots, cardClouds].every((all) => Array.isArray(all) && all.every((one) => typeof one?.id === "string")) || isNaN(Date.parse(file.made)) || typeof file.from?.id !== "string") throw wrong;
  if (new Set(jobs.map((j) => j.id)).size < jobs.length) throw wrong;
  body.data = Object.fromEntries(KEPT.flatMap((key) => (body.data[key] === undefined ? [] : [[key, body.data[key]]])));
  return { ...file, from: { id: file.from.id, name: String(file.from.name).slice(0, 100) }, body };
}

export async function unlock({ lock, sum }: Parcel, password: string): Promise<Secrets> {
  if (!lock) throw new Error("비밀번호가 들어 있지 않은 파일");
  const raw = (text: string) => Buffer.from(text, "base64");
  try {
    const open = createDecipheriv("aes-256-gcm", await keyFrom(password, raw(lock.salt)), raw(lock.iv)).setAAD(Buffer.from(sum)).setAuthTag(raw(lock.tag));
    return JSON.parse(Buffer.concat([open.update(raw(lock.data)), open.final()]).toString("utf8")) as Secrets;
  } catch {
    throw new Error("암호가 맞지 않음");
  }
}

// The one that is being looked at: read once, and forgotten after a while.
let opened: { token: string; parcel: Parcel; until: number } | undefined;
const HOLDS = 60 * 60 * 1000;
export async function openFor(bytes: Buffer): Promise<OpenedView> {
  const parcel = await openSelf(bytes), me = await here(), token = randomUUID();
  opened = { token, parcel, until: Date.now() + HOLDS };
  setTimeout(() => { if (opened?.token === token) opened = undefined; }, HOLDS).unref();
  return { token, made: parcel.made, version: parcel.version, from: parcel.from, here: me, own: parcel.from.id === me.id, locked: !!parcel.lock };
}
function held(token: unknown) {
  if (!opened || opened.token !== token || Date.now() > opened.until) throw new Error("파일을 다시 선택 필요");
  return opened;
}
export async function unlockFor(token: unknown, password: string) {
  const { parcel } = held(token);
  parcel.secrets = await unlock(parcel, password);
}
export const forgetOpened = () => { opened = undefined; };

// ---- What it would change

// The file as it would be put in: with the passwords out of it, or else those that are on this PC for the same thing.
function filled({ body, secrets }: Parcel, now: Data) {
  const data = structuredClone(body.data), notify = structuredClone(body.notify ?? {});
  const mine = new Map(spotsOf(now, now.notify).map((s) => [keyOf(s.lack), s]));
  for (const spot of spotsOf(data, notify)) {
    const key = keyOf(spot.lack), out = secrets?.[key], own = mine.get(key);
    if (out) { for (const name of spot.keys) if (typeof out[name] === "string") spot.box[name] = out[name]; }
    else if (own && has(own) && JSON.stringify(own.like) === JSON.stringify(spot.like)) for (const name of spot.keys) if (own.box[name] !== undefined) spot.box[name] = own.box[name];
  }
  // One that cannot send is off until it is connected again.
  for (const { id } of lacking(data, notify, body.lacks).filter((l) => l.of === "notify")) Object.assign(notify[id as "mail"]!, { on: false });
  return { data, notify, lacks: lacking(data, notify, body.lacks) };
}
const plain = (job: Job) => { const copy = structuredClone(job); delete copy.scheduledFrom; delete copy.returned; scrub(copy); return JSON.stringify(Object.entries(copy).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))); };
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export async function previewOf(token: unknown): Promise<PreviewView> {
  const { parcel } = held(token), now = await read(), { data, notify, lacks } = filled(parcel, now), jobs = data.jobs!, ids = new Set(jobs.map((j) => j.id));
  const only = now.jobs.filter((j) => !ids.has(j.id)), all = { ...now, depots: joined(now.depots, data.depots), jobs: [...only, ...jobs] };
  const checks = await Promise.all(jobs.map((job) => checkCard(job, all, parcel.made, lacks)));
  const cards = jobs.map((job, i) => { const old = now.jobs.find((j) => j.id === job.id); return { ...checks[i], change: !old ? "new" as const : plain(old) === plain(job) ? "same" as const : "change" as const }; });
  const stores = (data.depots ?? []).map((depot) => { const old = now.depots?.find((d) => d.id === depot.id); return { name: depot.name || depot.dest || depot.drive?.folder || "", change: !old ? "new" as const : same([old.name, old.dest, old.drive?.folder], [depot.name, depot.dest, depot.drive?.folder]) ? "same" as const : "change" as const }; });
  const settings = [...(data.limits && !same({ ...limitsNow(), ...data.limits }, limitsNow()) ? ["개수 제한"] : []), ...(speedIn(data) && !same(speedIn(data), speedNow()) ? ["업로드 속도"] : []), ...(data.records?.years !== now.records?.years || data.records?.max !== now.records?.max ? ["기록 보관 기간"] : []), ...(notify.daily && !same(notify.daily, now.notify?.daily) ? ["일일 보고서"] : []), ...(notify.weekly && !same(notify.weekly, now.notify?.weekly) ? ["주간 요약"] : [])];
  return { unlocked: !!parcel.secrets, cards, only: only.map((j) => j.name), stores, settings, notify: Object.keys(WAYS).filter((way) => notify[way as "mail"]), lacks, runs: Object.values(parcel.body.history).reduce((n, text) => n + text.split("\n").filter(Boolean).length, 0) };
}

// ---- Putting it in

function speedIn({ speed }: Partial<Data>) {
  try { return speed && parseSpeed(speed); } catch { return undefined; }
}

const joined = <T extends { id: string }>(mine: T[] = [], theirs: T[] = []) => { const ids = new Set(theirs.map((one) => one.id)); return [...mine.filter((one) => !ids.has(one.id)), ...theirs]; };
// What was written down here stays, and is the one that counts: it can say that a file is gone by now.
async function addLines(at: string, text: string, keyFor: (one: Record<string, unknown>) => string, more: object[] = []) {
  const rows = (all: string) => all.split("\n").flatMap((line) => { try { return [JSON.parse(line) as Record<string, unknown>]; } catch { return []; } });
  const mine = [...rows(await textOf(at)), ...more as Record<string, unknown>[]], known = new Set(mine.map(keyFor)), fresh = rows(text).filter((one) => !known.has(keyFor(one)));
  if (!fresh.length && !more.length) return;
  const all = [...mine, ...fresh].map((one, i) => ({ one, i, t: Date.parse(String(one.at)) || 0 })).sort((a, b) => a.t - b.t || a.i - b.i);
  await fs.mkdir(path.dirname(at), { recursive: true });
  await fs.writeFile(`${at}.tmp`, all.map(({ one }) => `${JSON.stringify(one)}\n`).join(""));
  await replace(`${at}.tmp`, at);
}

export const aside = path.join(dataDir, "before-restore");
export async function asides() {
  const names = await fs.readdir(aside).catch(() => [] as string[]);
  return names.filter((n) => /^\d{8}-\d{6}\.json\.gz$/.test(n)).sort().reverse().map((name) => ({ name, at: new Date(name.replace(/^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d).*$/, "$1-$2-$3T$4:$5:$6")).toISOString() }));
}
export async function asideFile(name: unknown) {
  const one = (await asides()).find((its) => its.name === name);
  if (!one) throw new Error("없는 파일");
  return fs.readFile(path.join(aside, one.name));
}
// The settings as they are, twice: as a file like any other, which can be restored in the same way, and as they lie here.
async function putAside() {
  const { bytes, made } = await makeSelf(), stamp = stampOf(new Date(made));
  await fs.mkdir(aside, { recursive: true });
  await fs.copyFile(path.join(dataDir, "backups.json"), path.join(aside, `${stamp}.backups.json`)).catch((e: NodeJS.ErrnoException) => { if (e.code !== "ENOENT") throw e; });
  await fs.writeFile(path.join(aside, `${stamp}${ENDING}`), bytes);
  for (const { name } of (await asides()).slice(BEFORE)) for (const gone of [name, name.replace(ENDING, ".backups.json")]) await fs.rm(path.join(aside, gone), { force: true });
}

function atRest(jobs: Job[]) {
  if (shared.updating) throw new Error("버전업 중. 끝난 뒤 가능");
  if (shared.active.size) throw new Error("백업 중. 끝난 뒤 가능");
  if (drilling()) throw new Error("복원 테스트 중. 끝난 뒤 가능");
  for (const { id } of jobs) notCopying(id);
}

export async function restoreSelf(token: unknown) {
  const { parcel } = held(token), by = actor(), me = await here();
  atRest((await read()).jobs);
  await putAside();
  // Told as one thing, and not once for each card.
  const counts = await as("", () => update(async (d) => {
    atRest(d.jobs);
    const { data, notify } = filled(parcel, d), { history, acts, drills, stored } = parcel.body, jobs = data.jobs!;
    learn([jobs, data.depots, data.cardClouds, notify]);
    const old = new Map(d.jobs.map((j) => [j.id, j])), changed = jobs.filter((job) => { const its = old.get(job.id); return !its || plain(its) !== plain(job); }), now = new Date().toISOString();
    for (const { id } of jobs) if (history[id]) await addLines(historyAt(id), history[id], (e) => `${e.at} ${e.message}`);
    await addLines(historyAt("activity"), acts, (a) => String(a.id), await fs.access(historyAt("activity")).then(() => [], () => [...(d.acts ?? [])].reverse() as Act[]));
    await addLines(historyAt("drills"), drills, (r) => String(r.id));
    await addStored(stored);
    const moved = new Set(changed.map((j) => j.id));
    d.jobs = [...d.jobs.flatMap((job) => { const its = jobs.find((j) => j.id === job.id); return [its && moved.has(job.id) ? { ...its, returned: true as const, scheduledFrom: now } : its ? { ...its, ...(job.returned && { returned: job.returned }), ...(job.scheduledFrom && { scheduledFrom: job.scheduledFrom }) } : job]; }), ...changed.filter((j) => !old.has(j.id)).map((job) => ({ ...job, returned: true as const, scheduledFrom: now }))];
    d.trash = d.trash?.filter((t) => !jobs.some((j) => j.id === t.job.id));
    for (const { id } of jobs) {
      const theirs = data.state?.[id], mine = d.state[id];
      if (theirs && !(mine && Date.parse(mine.finishedAt ?? "") >= (Date.parse(theirs.finishedAt ?? "") || 0))) d.state[id] = theirs;
      if (data.usual?.[id] && !d.usual?.[id]) (d.usual ??= {})[id] = data.usual[id];
      if (data.archived?.[id] && !d.archived?.[id]) (d.archived ??= {})[id] = data.archived[id];
      const log = (await readHistory(id)).slice(0, 3);
      if (log.length) (d.logs ??= {})[id] = log;
      delete d.trials?.[id];
    }
    d.ways = { ...data.ways, ...d.ways };
    d.depots = joined(d.depots, data.depots);
    d.cardClouds = [...(d.cardClouds ?? []).filter((c) => !jobs.some((j) => j.id === c.owner)), ...(data.cardClouds ?? [])];
    d.guests = joined(data.guests, d.guests);
    d.outs = [...(data.outs ?? []).filter((one) => !d.outs?.some((its) => its.at === one.at)), ...(d.outs ?? [])];
    d.removedTests = [...new Set([...(d.removedTests ?? []), ...(data.removedTests ?? [])])];
    if (data.limits) d.limits = { ...limitsNow(), ...data.limits };
    const speed = speedIn(data);
    if (speed) d.speed = speed;
    if (data.records) d.records = { ...d.records, years: data.records.years, max: data.records.max };
    for (const key of ["autoDrillsReset", "storesMoved", "depotsSplit"] as const) if (data[key]) d[key] = true;
    if (data.outSince && (!d.outSince || data.outSince < d.outSince)) d.outSince = data.outSince;
    d.notify = { ...d.notify, ...notify };
    const before = lacking(d, d.notify, d.self?.restored?.lacks ?? []); // of an earlier file, and still not there
    d.self = { ...d.self, id: me.id, restored: { at: now, made: parcel.made, from: parcel.from, lacks: [...before.filter((l) => !parcel.body.lacks.some((its) => keyOf(its) === keyOf(l))), ...parcel.body.lacks] } };
    addAct(d, null, `대시보드 되살림 (${parcel.from.name}, 백업 카드 ${changed.length}개)`, "did", by);
    return { cards: changed.length, same: jobs.length - changed.length };
  }));
  shared.probes.clear();
  forgetOpened();
  log(`the settings of ${parcel.from.name} from ${parcel.made} were put in: ${counts.cards} cards`);
  return counts;
}

// ---- Switching the cards on

export async function checkReturned(ids: unknown): Promise<CardCheck[]> {
  const data = await read(), wanted = Array.isArray(ids) ? new Set(ids.map(String)) : undefined;
  return Promise.all(data.jobs.filter((j) => j.returned && (!wanted || wanted.has(j.id))).map((job) => checkCard(job, data)));
}
// Looked at once more: what was on the page can be old by now. off: the person said that the dashboard on the old PC does not run any more.
export async function readyReturned(ids: unknown, off: boolean) {
  const { self } = await read(), from = self?.restored?.from;
  if (from && from.id !== self?.id && !self?.restored?.off && !off) throw new Error("예전 PC의 대시보드를 껐는지 확인 필요");
  const checks = await checkReturned(ids), good = checks.filter((c) => c.good).map((c) => c.id);
  if (!good.length) throw new Error(checks[0]?.seen.find((s) => s.state === "bad")?.text ?? "확인할 카드 없음");
  await update((d) => {
    for (const job of d.jobs) if (job.returned && good.includes(job.id)) { delete job.returned; job.scheduledFrom = new Date().toISOString(); addAct(d, job, "되살린 카드 확인 완료"); }
    if (off && d.self?.restored) d.self.restored.off = true;
  });
  return { on: good.length, left: checks.length - good.length };
}
