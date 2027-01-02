import { HELD, isAway } from "../held";
import { cardName, TYPE_NAME } from "../names";
import { FIRST_PLACE, STORE_PLACE } from "../places";
import { cloudName, fileOf, needsTemp, stepEntry, steps } from "../steps";
import type { Drive, JobType, JobView, LogEntry, StepId } from "../types";
import { type Ends, OURS } from "../virtual-id";
import type { Scene, Trouble } from "../virtual-scene";
import { type Model, pcId, type Ran, type Rule as Cards } from "./cards";
import { BROKEN, MISSING } from "./drills";
import { Log, luck, type Rule } from "./log";
import { copiesFor, COPIES, linksOf } from "./stores";
import { between, cardsOn, type Disk, diskOf, type Drawn, faultOf, isLost, keptOf, type Lite, lostText, MAKES, one, type Pc, recent, SAVES, SHARE, sumOf, w } from "./world";

// What is made at once in developer mode: PCs and cards with all they did so far.
const DAY = 86_400_000, TB = 1e12;
const TYPES: JobType[] = ["gitea", "postgres", "docker", "folder", "jenkins", "mysql", "perforce", "mongodb", "gitlab", "redis", "teamcity", "oracle", "svn", "mariadb", "mssql"];
export const typeAt = (i: number) => TYPES[i % TYPES.length];
const TURNS = 5; // cards after which the clouds come again
const LATE = 9; // days without a backup

const no2 = (n: number) => String(n).padStart(2, "0");
export const nameAt = (type: string, at: Date) => `${type}-${at.getFullYear()}${no2(at.getMonth() + 1)}${no2(at.getDate())}-${no2(at.getHours())}${no2(at.getMinutes())}${no2(at.getSeconds())}`;
const LOOSE: JobType[] = ["folder", "docker", "jenkins", "svn"]; // kept as folders on a disk
export function good(job: Pick<JobView, "prefix" | "drive" | "type">, at: Date) {
  const name = nameAt(job.prefix!, at), { drive } = job;
  if (drive) return drive.s3 ? `${name}.zip 파일을 3개로 나눠 ${cloudName(drive)}에 저장 완료` : `${name}.zip 파일을 ${cloudName(drive)}에 저장 완료`;
  return LOOSE.includes(job.type) ? `${name} 폴더에 저장 완료` : `${name}.zip 파일로 저장 완료`;
}
export const next = (time: string, now = Date.now()) => { const at = new Date(now); at.setHours(Number(time.slice(0, 2)), Number(time.slice(3)), 0, 0); if (at.getTime() < now) at.setDate(at.getDate() + 1); return at.toISOString(); };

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
  const { noSource } = faultOf(job);
  if (noSource) return { step: list[0].id, message: noSource };
  if (isLost(job)) return { step: list[0].id, message: lostText(job) };
  const [step, message] = one(reasons(job));
  return { step, message };
}

const virtualName = (type: JobType, own: Pick<JobView, "name" | "type">[]) => cardName(type, own as JobView[], true);

// A single card added from the dashboard starts without settings or history.
export function blankCard(type: JobType, pc: string): JobView {
  const n = ++w.made.cards;
  w.logs.set(OURS + n, Log.empty()); // what reads or writes it counts on one
  return {
    id: OURS + n, pc, drillSkipTested: true, drillNext: null, type, name: virtualName(type, cardsOn(pc)), prefix: `virtual-${type}-${n}`,
    source: "", address: "", program: "", dest: "", days: 0, keep: 0, draft: true, enabled: true,
    status: "draft", detail: "", calm: null, next: null, lastSuccess: null, count: 0, size: null, durationMs: null,
    progress: null, trying: false, trial: null, stopped: null, laps: null, cancel: null, saved: null, rooms: {}, log: [],
  };
}

// size: how big its first backup was; calm: the latest ones went well; fails: the latest ones did not; nth: what its luck goes by; now: when it was made.
type Past = { runs: number; keep: number; ends: Ends; size: number; drive?: Drive; nth: number; now: number } & Pick<Rule, "calm" | "skip"> & { fails?: true };
function drawn(n: number, type: JobType, pc: string, name: string, { runs, keep, ends, size, drive, nth, now, calm, skip, fails }: Past): { job: Drawn; log: Log } {
  const time = `${no2((n * 7) % 24)}:${n % 2 ? "30" : "00"}`, whole = Math.round(size), first = next(time, now);
  const held = Object.hasOwn(HELD, type) || type === "forgejo" || type === "gitlab";
  const job: JobView = {
    id: `${OURS}${n}`, pc: pc || undefined, type, name, ...(pc && linksOf(pc, name, drive)), source: held ? "" : "/virtual", address: "", program: "", dest: drive ? "" : pc ? `${SAVES}\\virtual\\backup` : "/virtual/backup", tempDir: pc ? `${MAKES}\\virtual\\temp` : "/virtual/temp", ...(drive && { drive }), ...(held && { via: "docker", container: "virtual" }),
    sits: { [FIRST_PLACE]: n % 3 ? "other" : "same", [`${STORE_PLACE}copy`]: "other", [`${STORE_PLACE}archive`]: "other" }, // as on two disks, and some on one
    prefix: `virtual-${type}`, time, days: 1, keep, retryMinutes: 30, enabled: true,
    status: "ok", detail: "", calm: null, next: first, lastSuccess: null, count: 0, size: whole, durationMs: null,
    progress: null, trying: false, trial: null, stopped: null, laps: null, cancel: null, saved: null, drillSkipTested: true, drillNext: null, drilled: null, drilling: null, rooms: {}, log: [],
  };
  const list = steps(job), { prefix } = job;
  const rule: Rule = {
    nth, runs, keep, size: whole, first: Date.parse(first), ends, calm, skip, why: whysOf(job), good: (at) => good({ prefix, drive, type }, at),
    ...(fails && { beaten: { count: IN_A_ROW, why: { message: UNREACHED, ...stepEntry(list, list[0].id) } } }),
  };
  let log = new Log(rule);
  // The last one that is told of went well.
  if (skip === LATE) { let more = 0; while (more < log.length && !log.brief(more).ok) more++; if (more) log = new Log({ ...rule, skip: skip + more }); }
  return { job: { ...job, ...told(job, log) }, log };
}
const whysOf = (job: JobView) => { const list = steps(job); return reasons(job).map(([step, message]) => ({ message, ...stepEntry(list, step) })); };
// One more, made by hand.
export function card(type: JobType, pc: string): Drawn {
  const n = ++w.made.cards, name = virtualName(type, cardsOn(pc)), { job, log } = drawn(n, type, pc, name, { runs: 6, keep: 3, ends: w.ends, size: between(2e7, 9e10), nth: n, now: Date.now() });
  w.logs.set(job.id, log);
  if (pc) w.stores.copied.set(job.id, copiesFor(n, keptOf({ ...job, count: Math.min(4, job.count ?? 0) })));
  return job;
}

// What its card says after all that is in the log.
function told(job: JobView, log: Log): Partial<JobView> {
  const { last: first } = log, newest = log.length ? log.at(0) : undefined;
  let last: LogEntry | undefined;
  for (let n = 0; n < log.length && !last; n++) if (log.brief(n).ok) last = log.at(n);
  return {
    log: recent(log), count: Math.min(job.keep, log.files), status: newest?.ok === false ? "failed" : "ok", detail: newest?.message ?? "",
    stopped: newest?.ok === false ? steps(job).find((s) => s.name === newest.step)?.id ?? null : null, lastSuccess: last?.at ?? null, durationMs: last?.durationMs ?? null, size: last?.size ?? job.size,
    ...(first && { scheduledFrom: new Date(Date.parse(first.at) - 3_600_000).toISOString() }),
  };
}

// The next size a disk is sold in that has room for these and for what comes.
const roomFor = (bytes: number) => { let total = TB; while (total * 0.7 < bytes) total *= 2; return total; };
const disk = (id: string, total: number, rest: number, cloud?: Disk["cloud"]): Disk => ({ id, name: cloud ? cloudName(cloud) : id, total, rest, ...(cloud && { cloud }) });
const copies = (): Disk => ({ ...disk(COPIES, 4 * TB, 0.8 * TB), copies: true });
export const newPc = (): Pc => { const n = ++w.made.pcs; return { id: `${OURS}pc-${n}`, name: `가상 PC ${n}`, online: true, behind: 0, disks: [disk(MAKES, TB, 0.6 * TB), disk(SAVES, 4 * TB, TB), copies()] }; };

export const GOOGLE: Drive = { clientId: "", folder: "virtual", connection: "ok", way: { mine: true, names: ["백업", "virtual"], at: "" } };
export const DROPBOX: Drive = { ...GOOGLE, way: undefined, s3: { kind: "dropbox", region: "", bucket: "", prefix: "virtual", accessKey: "virtual" } };

// What can be wrong with a card besides, and which ones it can happen to.
const UNREACHED = "서버에 연결할 수 없음. 주소 또는 포트 문제", IN_A_ROW = 5; // failures one after the other
type Mark = "fails" | "due" | "dest" | "source" | "wrong" | "changed" | "broken" | "missing" | "test";
type Spot = { p: number; i: number; type: JobType; cloud: boolean };
const served = ({ type }: Spot) => isAway({ type, via: "docker" });
// beside: stands above that there is no room; with: can be on one card with these.
const MARKS: { mark: Mark; of: Trouble; fits?: (at: Spot) => boolean; beside?: true; with?: Mark[] }[] = [
  { mark: "fails", of: "fails", fits: served }, { mark: "due", of: "due" }, { mark: "dest", of: "folder", fits: (at) => !at.cloud },
  { mark: "source", of: "folder", fits: (at) => !served(at), beside: true }, { mark: "wrong", of: "wrong", fits: (at) => !served(at) && !at.cloud, beside: true },
  { mark: "changed", of: "changed", beside: true }, { mark: "broken", of: "drill", beside: true, with: ["changed"] }, { mark: "missing", of: "drill", beside: true }, { mark: "test", of: "test", fits: served, beside: true, with: ["missing"] },
];
const PCS = 30, EACH = 60; // so many are looked at
const MUST: Mark[] = ["source", "dest"]; // never where it does not fit
const keyOf = ({ p, i }: Pick<Spot, "p" | "i">) => `${p} ${i}`;
const driveAt = (i: number) => (i % TURNS === 1 ? GOOGLE : i % TURNS === 3 ? DROPBOX : undefined);
// Each gets a card of its own as long as there are enough, on the PC with the fewest of them. What already stands on a card is not hidden by something else.
function markCards(many: number, cards: number, slotOf: (p: number, i: number) => number, troubles: Trouble[], home: (which: Trouble) => number, away: number) {
  const marks = new Map<string, Mark[]>(), load = Array.from({ length: many }, () => 0);
  if (!troubles.length) return marks;
  // Among the first ones there is one for each.
  const near = Math.min(many, PCS), each = Math.min(cards, EACH);
  const all = Array.from({ length: near * each }, (_, n): Spot => { const p = Math.floor(n / each), i = slotOf(p, n % each); return { p, i, type: typeAt(p * cards + (n % each)), cloud: !!driveAt(i) }; })
    .filter(({ p, i }) => (p !== away || many === 1) && !(p === home("cloud") && (i === 1 || i === 3)) && !(p === home("late") && i === 2));
  for (const { mark, of, fits = () => true, beside, with: others } of MARKS) {
    if (!troubles.includes(of)) continue;
    const least = (list: Spot[]) => list.reduce<Spot | undefined>((best, at) => (!best || load[at.p] < load[best.p] ? at : best), undefined);
    const bare = all.filter((at) => !marks.has(keyOf(at))), roomy = bare.filter((at) => at.p !== home("full") || at.cloud), tight = beside ? bare : [];
    const any = MUST.includes(mark) ? [] : [roomy, tight];
    const at = [roomy.filter(fits), tight.filter(fits), ...any, all.filter((at) => marks.get(keyOf(at))?.every((one) => others?.includes(one)))].map(least).find(Boolean);
    if (!at) continue;
    marks.set(keyOf(at), [...(marks.get(keyOf(at)) ?? []), mark]);
    load[at.p]++;
  }
  return marks;
}
// The same as with the real ones: what status.ts makes of it.
function marked(job: Drawn, mark: Mark): Drawn {
  const soon = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
  if (mark === "fails") return { ...job, status: "retry", next: soon(between(3, job.retryMinutes!)) };
  if (mark === "source") { const source = "F:\\virtual"; return { ...job, source, fault: { noSource: `원본 폴더를 열 수 없음: ${source}` } }; }
  if (mark === "dest") { const dest = `${SHARE}\\backup`; return { ...job, dest, depot: undefined, fault: { noDest: `저장할 위치를 열 수 없음: ${dest}` } }; }
  if (mark === "due") { const at = new Date(job.next!); at.setDate(at.getDate() - 1); return { ...job, status: "late", detail: "", stopped: null, next: at.toISOString() }; }
  if (mark === "wrong") return { ...job, draft: true, wrong: ["원본 폴더와 저장할 위치는 서로 안에 들어 있을 수 없음"], status: "draft", detail: "", stopped: null, next: null };
  if (mark === "changed") return { ...job, fault: { changed: keptOf(job).slice(0, 2).map((e) => fileOf(e.message)!) } };
  if (mark === "test") return { ...job, trial: { ok: false, at: soon(-between(5, 50)), message: UNREACHED, step: steps(job)[0].id } };
  return mark === "missing" ? { ...job, count: 0 } : job;
}

// So many cards differ from each other: after them kind, time and luck are the same again.
const ROUND = 1320; // 15 kinds, 24 times, every 11th fails
const GROWS = 0.01; // one can be so much bigger than the last
// Everything as it was asked for: the rule all cards go by, and those few by themselves that something is wrong with.
export function build({ pcs: many, cards, runs, files, drills, troubles }: Scene) {
  const now = Date.now(), { ends } = w, days = runs > 100 ? 30 : 7;
  const away = troubles.includes("away") ? many - 1 : -1, near = away > 0 ? many - 1 : many; // the last one, so that nothing else is on it
  const home = (which: Trouble) => { const i = troubles.indexOf(which); return i < 0 ? -1 : i % near; }; // each on a PC of its own, as long as there are enough
  // What is to be seen at a card with a place of its own needs that place also when each PC has only one card.
  const slotOf = (p: number, i: number) => (cards > 1 ? i : p === home("cloud") ? 3 : p === home("late") || p === home("full") ? 2 : p % TURNS);
  const even = cards === 1 || cards % TURNS === 0, models = new Map<number, Model>(); // even: the clouds come again with everything else
  const kindOf = (n: number) => (even ? n % ROUND : (n % ROUND) * TURNS + ((n % cards) % TURNS));
  const sizeOf = (kind: number) => 3e8 + luck(kind, 7) * (1.6e10 - 3e8);
  const nameOf = (n: number, i: number) => `가상 ${TYPE_NAME[typeAt(n)]} ${no2(Math.floor(i / TYPES.length) + 1)}`;
  const modelOf = (kind: number): Model => {
    let model = models.get(kind);
    if (model) return model;
    const n = even ? kind : Math.floor(kind / TURNS), type = typeAt(n), made = drawn(n + 1, type, pcId(0), "", { runs, keep: files, ends, size: sizeOf(kind), drive: driveAt(kind % TURNS), nth: kind + 1, now });
    const job = made.job, copied = copiesFor(kind + 1, made.log.keptFiles(Math.min(4, job.count ?? 0))), its = drills ? w.drills.begin(job, made.log, days, ends, undefined, kind + 1) : undefined;
    const lite: Lite = { disk: diskOf(job), temp: needsTemp(job), size: job.size ?? 0, keep: job.keep, count: job.count ?? 0, kept: made.log.keptSize(job.count ?? 0), copied: Object.values(copied).reduce((n, files) => n + sumOf(files), 0), busy: false };
    models.set(kind, model = { job: { ...job, ...its?.card }, log: made.log, copied, lite, why: whysOf(job), ...(its && { own: its.own }) });
    return model;
  };
  // How big the backups were that a card made since: each a little more than the one before.
  const grown = (kind: number, size: number, times: number) => { for (let i = 1; i <= times; i++) size *= 1 + GROWS * luck(kind, i, 9); return Math.round(size); };
  const goods = (kind: number, model: Model, ran: Ran) => { let nth = ran.runs.filter((r) => r.ok).length; return ran.runs.map((r) => (r.ok ? grown(kind, model.lite.size, nth--) : 0)); };
  const leftOf = (model: Model, ran: Ran) => (ran.stay < 0 ? model.lite.count : Math.min(model.lite.count, ran.stay));
  // What the how manyth of them deleted: first those that were there, the oldest first, then its own.
  const outAt = (kind: number, model: Model, ran: Ran, nth: number) => {
    const left = leftOf(model, ran), m = left + nth - model.job.keep - 1;
    return m < 0 ? undefined : { out: { n: 1, size: m < left ? model.log.fileSizes(left - 1 - m, left - m) : grown(kind, model.lite.size, m - left + 1) } };
  };
  const logAfter = (kind: number, model: Model, ran: Ran) => {
    const log = model.log.clone(), sizes = goods(kind, model, ran);
    let nth = ran.runs.filter((r) => r.ok).length;
    if (ran.stay >= 0) log.cut(model.lite.count, ran.stay);
    log.added = ran.runs.map((r, i): LogEntry => {
      const at = new Date(r.at), its = { at: at.toISOString(), durationMs: r.took };
      return r.ok ? { ok: true, ...its, message: good(model.job, at), size: sizes[i], ...(r.gone && { gone: true }), ...outAt(kind, model, ran, nth--) } : r.off ? { ok: false, cancelled: true, ...its, message: "취소함" } : { ok: false, ...its, ...model.why[r.why] };
    });
    log.rev += ran.runs.length + 1;
    return log;
  };
  const cleaned = new Map<string, Lite>();
  const rule: Cards = {
    now, pcs: many, cards, kinds: even ? ROUND : ROUND * TURNS, kindOf, modelOf, nameOf: (n) => nameOf(n, n % cards),
    dress(n, { job }) { const p = Math.floor(n / cards), pc = pcId(p), name = nameOf(n, n - p * cards); return { ...job, id: `${OURS}${n + 1}`, pc, name, ...linksOf(pc, name, job.drive) }; },
    after(n, model, ran) {
      const log = logAfter(kindOf(n), model, ran), [newest] = ran.runs, last = log.added.find((e) => e.ok), count = Math.min(model.job.keep, leftOf(model, ran) + ran.runs.filter((r) => r.ok && !r.gone).length);
      return {
        count, log: recent(log), ...(newest && { status: newest.ok ? "ok" : newest.off ? "cancelled" : "failed", detail: log.added[0].message, stopped: newest.ok || newest.off ? null : stepOf(model.job, log.added[0]), next: next(model.job.time!, newest.at + newest.took) }),
        ...(last && { lastSuccess: last.at, durationMs: last.durationMs, size: last.size! }),
      };
    },
    liteAfter(n, model, ran, copies) {
      // Many are the same after a cleanup.
      const kind = kindOf(n), key = ran.runs.length ? "" : `${kind} ${ran.stay} ${copies}`, had = key && cleaned.get(key);
      if (had) return had;
      const sizes = goods(kind, model, ran), left = leftOf(model, ran), fresh = ran.runs.flatMap((r, i) => (r.ok && !r.gone ? [sizes[i]] : [])).slice(0, model.job.keep), count = Math.min(model.job.keep, left + fresh.length);
      const newest = ran.runs.findIndex((r) => r.ok), all = Object.values(model.copied).flat();
      const its = { ...model.lite, count, size: newest < 0 ? model.lite.size : sizes[newest], kept: fresh.reduce((n, one) => n + one, 0) + keptOfModel(model, count - fresh.length), copied: copies ? all.reduce((n, e, bit) => n + (copies & (1 << bit) ? 0 : e.size ?? 0), 0) : model.lite.copied };
      if (key) cleaned.set(key, its);
      return its;
    },
  };
  w.jobs.begin(rule);
  w.logOf = (n) => { const ran = w.jobs.ranOf(n), kind = kindOf(n), model = modelOf(kind); return ran ? logAfter(kind, model, ran) : model.log; };
  w.goodOf = (n, at) => good(modelOf(kindOf(n)).job, at);
  w.sizeAfter = (n, times) => { const kind = kindOf(n); return grown(kind, modelOf(kind).lite.size, times); };
  w.outAfter = (n, times) => { const kind = kindOf(n); return outAt(kind, modelOf(kind), w.jobs.ranOf(n)!, times)?.out; };
  w.made = { ...w.made, cards: many * cards, pcs: many };

  // Those that are not as the rule has them.
  const marks = markCards(many, cards, slotOf, troubles, home, away), apart = new Set<string>(marks.keys());
  const add = (p: number, i: number) => { if (p >= 0 && (cards === 1 || i < cards)) apart.add(keyOf({ p, i })); };
  add(home("cloud"), 1); add(home("cloud"), 3); add(home("late"), 2);
  if (cards === 1) for (const which of ["cloud", "late", "full"] as const) if (home(which) >= 0) add(home(which), slotOf(home(which), 0));
  const at = new Map<number, number[]>();
  for (const key of apart) { const [p, i] = key.split(" ").map(Number); if (cards === 1 ? slotOf(p, 0) === i : true) at.set(p, [...at.get(p) ?? [], i]); }
  const pcs = Array.from({ length: many }, (_, p): Pc => { let disks: Disk[] | undefined; return { id: pcId(p), name: `가상 PC ${p + 1}`, online: p !== away, behind: p === home("old") ? 12 : 0, get disks() { return disks ??= disksOf(p, rule); } }; });
  w.pcs = pcs;
  for (const [p, own] of at) {
    const pc = pcs[p], has = (which: Trouble) => home(which) === p;
    for (const i of own) {
      const n = p * cards + (cards === 1 ? 0 : i), its = driveAt(i), drive = its && { ...its, ...(i === 1 && has("cloud") && { ends: new Date(now + 0.8 * DAY).toISOString() }) }, mine = marks.get(keyOf({ p, i })) ?? [], kind = kindOf(n);
      const skip = i === 2 && has("late") ? LATE : mine.includes("due") ? 1 : 0; // due: the last one never began
      const made = drawn(n + 1, typeAt(n), pc.id, nameOf(n, n - p * cards), { runs, keep: files, ends, size: sizeOf(kind), drive, nth: kind + 1, now, skip, calm: mine.length > 0, ...(mine.includes("fails") && { fails: true }) }), { log } = made;
      let job = made.job;
      w.logs.set(job.id, log);
      w.stores.copied.set(job.id, copiesFor(n + 1, log.keptFiles(Math.min(4, job.count ?? 0))));
      const failed = mine.includes("broken") ? BROKEN : mine.includes("missing") ? MISSING : undefined;
      if (drills || failed) { const its = w.drills.begin(job, log, days, ends, failed, kind + 1); w.drills.by.set(job.id, its.own); job = { ...job, ...its.card }; }
      job = mine.reduce(marked, job);
      w.jobs.set(job.id, i === 3 && has("cloud") ? { ...job, drive: { ...job.drive!, connection: "expired" as const, s3: { ...job.drive!.s3!, expired: true } } } : job);
    }
    const all = [...w.jobs.lites(pc.id)], disks = fitted(all), saves = disks[1];
    if (has("full")) { const its = all.filter((one) => one.disk === SAVES); saves.rest = saves.total - its.reduce((n, one) => n + one.kept, 0) - Math.max(...its.map((one) => one.size)) * 0.6; }
    if (cardsOn(pc.id).some((j) => faultOf(j).noDest)) disks.push(disk(SHARE, 0, 0));
    pcs[p] = { id: pc.id, name: pc.name, online: pc.online, behind: pc.behind, disks };
  }
}
const stepOf = (job: JobView, entry: LogEntry) => steps(job).find((s) => s.name === entry.step)?.id ?? null;
const kepts = new WeakMap<Model, Map<number, number>>();
function keptOfModel(model: Model, count: number) {
  if (count === model.lite.count) return model.lite.kept;
  let known = kepts.get(model);
  if (!known) kepts.set(model, known = new Map());
  let size = known.get(count);
  if (size === undefined) known.set(count, size = model.log.keptSize(count));
  return size;
}
// Disks with enough room for what the cards of a PC have there.
function fitted(all: Lite[]): Disk[] {
  const fit = (id: string, cloud?: Disk["cloud"]) => { const its = all.filter((one) => one.disk === id), total = roomFor(its.reduce((n, one) => n + one.kept + (one.keep - one.count + 1) * one.size * 1.2, 0)); return disk(id, total, total * 0.1, cloud); };
  return [disk(MAKES, TB, 0.6 * TB), fit(SAVES), copies(), fit("cloud google", {}), fit("cloud dropbox", { s3: { kind: "dropbox" } })];
}
const disksOf = (p: number, { cards, modelOf, kindOf }: Cards) => fitted(Array.from({ length: cards }, (_, i) => modelOf(kindOf(p * cards + i)).lite));
