import { PAGE } from "./pages";
import type { QueryDocumentSnapshot, Timestamp } from "@google-cloud/firestore";
import { randomUUID } from "node:crypto";
import { FIXED as F } from "./fixed";
import { osLanguage } from "./languages";
import { speaker } from "./notify-words";
import { warn } from "./log";
import { as } from "./actor";
import { phoneDownload } from "./relay-download";
import { exploreOrder, exploreRead, routeFor } from "./relay-explore";
import { confirmFor } from "./relay-hold";
import { fileStep, orderOf, phoneStores } from "./relay-files";
import { fileTag, part } from "./relay-read";
import { forgetAlive, isAlive, sayAlive, sumOf } from "./relay-alive";
import { farView, stateOf, through, watchPhone } from "./pcs";
import { lookAt, onSlept } from "./clock";
import { cloud, disconnect, publish, revoke, seal, unseal, type Cloud } from "./relay-cloud";
import { BUSY, offline, phoneProgress, readTarget, relayPeer, startThere, summary, tabCounts, target, Unavailable, virtualSummary } from "./relay-pcs";
export { relayPeer } from "./relay-pcs";
import { isNews, realTransfers, type Sent, sentOf, type Transfer, virtualTransfers, withTransfers } from "./relay-transfers";
import { read, saved, shared, update, type Data } from "./store";
import { origin, requestedIds } from "./relay-selection";
import { startVirtual, virtualBusy, virtualId } from "./relay-virtual";
import { runningFrom, tellRan, tellRunning } from "./relay-running";
import type { World } from "./virtual/world";
import type { Phone, PhoneKey } from "./types";

type Receipt = {
  id: string; uid: string; at: number; until: number; card?: string; started?: string; remote?: string; why?: string;
  state: "running" | "ok" | "failed" | "refused"; sent?: number; expired?: boolean; tell?: true; // tell: the phone is also told by a message how it stands
};
type Removal = Pick<Phone, "name" | "at"> & { uid: string; key: PhoneKey };
export type Relay = { pc: string; used: Receipt[]; leaving: Removal[] };
export const relayOf = (d: Data): Relay => d.relay ??= { pc: d.bosses?.[0]?.id ?? randomUUID(), used: [], leaving: [] };
export function release(d: Data, phone: Phone) {
  if (!phone.relay || !d.notify?.phone) return;
  const { uid } = phone.relay;
  relayOf(d).leaving.push({ uid, name: phone.name, at: phone.at, key: d.notify.phone.key });
}

type Run = (id: string, uid: string, started: (at: string) => void) => Promise<void>;
let run: Run;
let live: Data | undefined;
const members = () => live?.notify?.phone?.list.filter(p => p.relay) ?? [];
const member = (uid: string) => members().find(p => p.relay!.uid === uid)?.relay;
export const relayWatching = () => !!live?.notify?.phone?.show && members().length > 0;
const trouble = () => warn("Phone relay unavailable, will retry");
const retry = (fn: () => void) => setTimeout(fn, F.relayRetry).unref();

export function relayProgress() {
  tellRunning(live);
  if (live?.relay?.used.some(r => r.remote && r.state === "running")) wake();
}
let latest: Data | undefined;
let writing = false, scheduled: NodeJS.Timeout | undefined;
const previous = new Map<string, { content: string; moving?: Sent; count?: number; refreshed?: number }>();
export function relayState(d: Data) {
  lookAt(Date.now() + F.disk);
  latest = d;
  schedule();
}
function schedule(delay: number = F.relayWait) {
  if (writing || scheduled || !members().length) return;
  scheduled = setTimeout(() => {
    scheduled = undefined;
    writing = true;
    writeState().then(() => {
      writing = false;
      if (latest || virtualPending || !relayWatching() && [...previous.values()].some(p => p.content)) schedule();
    }, () => { writing = false; trouble(); schedule(F.relayRetry); });
  }, delay);
}
function visible(bytes: number) {
  let n = bytes, unit = 0;
  while (n >= 1023.5 && unit < 4) { n /= 1024; unit++; }
  return n.toFixed(n < 10 && unit ? 1 : 0) + ":" + unit;
}
let world: World | undefined;
let extra: ReturnType<typeof virtualSummary> | undefined;
let extraTransfers: Transfer[] = [];
let virtualPending = false, revision = -1, nextVirtual = 0, later: NodeJS.Timeout | undefined;
const virtualRuns = new Map<string, NonNullable<ReturnType<typeof startVirtual>>>();
const visibleWorld = () => live?.dev && relayWatching() ? world : undefined;
export function relayVirtual(source: World) {
  if (virtualRuns.size && [...virtualRuns.values()].some(status => status() !== "running")) wake();
  if (!source.phone && world !== source) return;
  world = source.phone ? source : undefined;
  if (!world) {
    extra = undefined;
    revision = -1;
    clearTimeout(later);
    later = undefined;
  }
  if (relayWatching() && (!world || revision !== world.rev && !later)) {
    virtualPending = true;
    schedule();
  }
}

let base: ReturnType<typeof summary> | undefined;
let language: string | undefined, translate = (text: string) => text;
// Manual and automatic writes share the same state documents and chunk counts.
type Refresh = { uid: string; when: number };
let writes = Promise.resolve();
function writeState(force?: Refresh) {
  const sent = writes.then(() => sendState(force));
  writes = sent.catch(() => {});
  return sent;
}

async function refreshState(uid: string, when: number) {
  const last = previous.get(uid)?.refreshed;
  if (last === undefined || when - last >= F.relayRefresh) await writeState({ uid, when });
  return { page: 1, pages: 1, total: 0, data: null };
}

async function sendState(force?: Refresh) {
  if (force && (!relayWatching() || !member(force.uid))) throw Error();
  if (!force) virtualPending = false;
  const way = live?.notify?.phone;
  if (!way || !live?.relay || !members().length) return;
  const data = force ? live : latest;
  if (data) {
    if (latest) latest = force ? data : undefined;
    await relayPeer(data, !!force);
    const next = data.notify?.language ?? osLanguage();
    if (next !== language) {
      translate = await speaker(next);
      language = next;
      revision = -1;
    }
    const first = !base;
    base = summary(data, translate);
    if (first) wake();
  }
  if (way.show && !base) return;
  const active = visibleWorld();
  const dirty = active && active.rev !== revision;
  const refresh = dirty && Date.now() >= nextVirtual;
  if (active && refresh) {
    extra = virtualSummary(live, active, translate);
    extraTransfers = virtualTransfers(active, live);
    revision = active.rev;
  } else if (dirty) {
    later ??= setTimeout(() => { later = undefined; virtualPending = true; schedule(0); }, nextVirtual - Date.now()).unref();
  }
  const snapshot = active && extra && base ? {
    ...base, clouds: [...base.clouds, ...extra.clouds],
    pcs: [{ ...base.pcs[0], cards: [...base.pcs[0].cards, ...extra.local] }, ...base.pcs.slice(1), ...extra.pcs],
  } : base;
  // Contact timestamps advance even when nothing visible changes.
  const content = way.show ? JSON.stringify(snapshot, (key, v) =>
    key === "seen" ? undefined : key === "free" && typeof v === "number" ? visible(v) : v) : "";
  const at = new Date().toISOString();
  const { items, state: told } = snapshot ? withTransfers(snapshot, [...realTransfers(live), ...active ? extraTransfers : []]) : { items: [] };
  const moving = sentOf(items);
  const names = new Map(snapshot?.pcs.map(p => [p.id, p.name]));
  // Only counted when something is written anyway: another number alone is not worth a write.
  let value: object | null | undefined;
  const whole = async () => {
    if (!content || !told) return null;
    const counts = await tabCounts(live!, active);
    return {
      ...told, at, overwrite: true, explore: true, across: true, usual: true, live: true, // live: the running backups can be had as messages, and a backup that was asked for with "tell" is told, see relay-running.ts; usual: "files" with act "usual" confirms a card that is held, see relay-hold.ts; across: files go to a store of another PC; files: a file that is there already can be overwritten; explore: the files can be gone through, see relay-explore.ts
      pcs: told.pcs.map(p => ({ ...p, counts: counts.get(p.id), seen: p.self ? at : p.seen,
        disks: p.disks.map(disk => ({ ...disk, ...origin(p) })),
      })),
      clouds: told.clouds.map(cloud => ({ ...cloud, pcName: names.get(cloud.pc) })),
    };
  };
  for (const phone of members()) {
    const { uid, key } = phone.relay!;
    const old = previous.get(uid);
    if (force ? uid !== force.uid : old?.content === content && !(content && isNews(old.moving, moving))) continue;
    value ??= await whole();
    const c = await cloud(way.key, live.relay.pc);
    if (active !== visibleWorld() || !member(uid) || !!way.show !== relayWatching() || way.key.project !== live.notify?.phone?.key.project) continue;
    const count = await publish(c, c.member(uid).collection("state"), key, value, old?.count);
    if (force && count === undefined) throw Error();
    if (refresh) nextVirtual = Date.now() + F.relayVirtual;
    if (member(uid)) previous.set(uid, { content, moving, count: count ?? old?.count, refreshed: force?.when ?? old?.refreshed });
    if (force) return;
  }
  if (force) throw Error();
}

// Read IDs and answer deadlines never enter the dashboard's data file.
type QueryTime = { until: number; written?: Timestamp };
const queries = new Map<string, QueryTime>();
let recovered: Cloud | undefined;

async function expireQueries(c: Cloud, used: Receipt[], now: number) {
  if (recovered !== c) {
    // After a restart only metadata is needed. Backup answers have their own durable receipts.
    const backups = new Set(used.map(r => r.id));
    const outstanding = await c.answers.select().get();
    for (const doc of outstanding.docs) if (!backups.has(doc.id) && !queries.has(doc.id) && !isAlive(doc.id)) {
      queries.set(doc.id, { until: doc.updateTime.toMillis() + F.relayRead, written: doc.updateTime });
    }
    recovered = c;
  }
  let next = Infinity;
  for (const [id, entry] of queries) {
    if (entry.written) {
      const due = entry.written.toMillis() + F.relayRead;
      if (due <= now) {
        await c.answers.doc(id).delete({ lastUpdateTime: entry.written }).catch(e => {
          if (e.code !== 5 && e.code !== 9) throw e;
        });
        delete entry.written;
      } else next = Math.min(next, due);
    }
    if (!entry.written && entry.until <= now) queries.delete(id);
    else if (entry.until > now) next = Math.min(next, entry.until);
  }
  return next;
}

// Each phone follows one answer document. Only schedule the next sample after
// the last write has settled, so slow Firestore writes cannot pile up.
const progressTimers = new Map<string, NodeJS.Timeout>();
function stopProgress(uid: string) {
  clearTimeout(progressTimers.get(uid));
  progressTimers.delete(uid);
}

function followProgress(c: Cloud, uid: string, id: string, request: Record<string, unknown>, key: string, first: ReturnType<typeof phoneProgress>) {
  const ref = c.answers.doc(id), until = Date.now() + F.relayWatch;
  let previous = JSON.stringify(first);
  const scheduleNext = () => {
    if (Date.now() + F.relayProgress >= until) return stopProgress(uid);
    const timer = setTimeout(() => {
      if (progressTimers.get(uid) !== timer) return;
      if (!live || !relayWatching() || member(uid)?.key !== key || Date.now() >= until) return stopProgress(uid);
      const entry = queries.get(id);
      if (!entry?.written) return stopProgress(uid);
      let next;
      try {
        next = phoneProgress(live, request, visibleWorld());
      } catch {
        next = { page: 1, pages: 1, total: 0, data: { cards: [] } };
      }
      const content = JSON.stringify(next);
      if (content === previous) return scheduleNext();
      const box = seal(key, ref.path, { v: 1, state: "ok", ...next });
      if (box.length >= 900_000) return stopProgress(uid);
      void ref.update({ at: c.time(), box }, { lastUpdateTime: entry.written }).then(result => {
        entry.written = result.writeTime;
        if (progressTimers.get(uid) !== timer) return;
        previous = content;
        if (next.total) scheduleNext();
        else stopProgress(uid);
      }).catch(() => {
        if (progressTimers.get(uid) === timer) stopProgress(uid);
        trouble();
      });
    }, F.relayProgress).unref();
    progressTimers.set(uid, timer);
  };
  scheduleNext();
}

async function storesForPhone(d: Data, request: Record<string, unknown>, page: number, world?: World) {
  const { pc, card } = request;
  if (!d.notify?.phone?.files || typeof pc !== "string" || !pc || typeof card !== "string" || !card || request.pcs !== undefined || request.not !== undefined) throw Error();
  const peer = virtualId(pc) ? undefined : target(d, pc);
  let data;
  if (peer) {
    const reply = await through(peer, "edit", "POST", "/api/jobs/phone-files", { stores: true, pc, card }, "phone");
    if (reply.status !== 200 || !Array.isArray(reply.body)) throw Error();
    data = reply.body;
  } else data = await phoneStores(d, pc, card, world);
  return part(data, page, PAGE);
}

async function answerRead(c: Cloud, doc: QueryDocumentSnapshot, request: Record<string, unknown>, uid: string, serverTime: number) {
  const d = live!, way = d.notify!.phone!, phone = member(uid);
  if (!phone || d.relay?.used.some(r => r.id === doc.id)) return doc.ref.delete({ lastUpdateTime: doc.updateTime });
  const when = doc.createTime.toMillis(), limit = (way.minutes ?? 10) * 60_000;
  const page = typeof request.page === "number" && Number.isSafeInteger(request.page) && request.page > 0 ? request.page : 1;
  const refused = { v: 1, state: "refused", page, pages: 0, total: 0, data: null };
  const ref = c.answers.doc(doc.id);
  let box = seal(phone.key, ref.path, refused);
  let progress: ReturnType<typeof phoneProgress> | undefined;
  if (way.show && request.v === 1 && typeof request.at === "string" && Number.isFinite(Date.parse(request.at)) &&
      serverTime >= when && serverTime - when <= limit) {
    try {
      const active = visibleWorld();
      if (request.what === "refresh") requestedIds(request);
      if (request.what === "progress") {
        stopProgress(uid);
        progress = phoneProgress(d, request, active);
      }
      const result = request.what === "download"
        ? await phoneDownload(d, request, () => !!live?.notify?.phone?.files && relayWatching() && member(uid)?.key === phone.key && active === visibleWorld())
        : request.what === "refresh" ? await refreshState(uid, when) : request.what === "explore" ? await exploreRead(d, request, active) : request.what === "stores" ? await storesForPhone(d, request, page, active) : progress ?? await readTarget(d, request, active);
      if (active !== visibleWorld()) throw Error();
      const reply = seal(phone.key, ref.path, { v: 1, state: "ok", ...result });
      if (reply.length < 900_000 && relayWatching()) box = reply;
      else progress = undefined;
    } catch (e) {
      progress = undefined;
      box = seal(phone.key, ref.path, { ...refused, why: e instanceof Unavailable ? e.message : "조회 불가" });
    }
  }
  if (!member(uid)) return;
  const batch = c.db.batch();
  batch.create(ref, { uid, at: c.time(), box });
  batch.delete(doc.ref, { lastUpdateTime: doc.updateTime });
  const [answer] = await batch.commit();
  queries.set(doc.id, { until: when + limit + F.relayDay, written: answer.writeTime });
  if (progress?.total && relayWatching() && member(uid)?.key === phone.key) {
    followProgress(c, uid, doc.id, request, phone.key, progress);
  }
}

const managing = new Set<string>();

async function fileReply(c: Cloud, doc: QueryDocumentSnapshot, uid: string, key: string, asked: Record<string, unknown>) {
  // Into a store of another PC: that is the way of the explorer, told in the shape of here.
  const request = asked.explore !== true && asked.to !== undefined ? { ...asked, explore: true, to: undefined, toPc: asked.to } : asked;
  const ref = c.answers.doc(doc.id);
  const world = visibleWorld(), phone = live!.notify!.phone!.list.find(p => p.relay?.uid === uid)!;
  const owner = fileTag([live!.relay!.pc, uid, key]), name = "폰 (" + phone.name + ")";
  const allowed = () => !!live?.notify?.phone?.files && relayWatching() && member(uid)?.key === key && world === visibleWorld();
  const write = async (result: object) => {
    if (!member(uid) || member(uid)?.key !== key) throw Error();
    const box = seal(key, ref.path, { v: 1, ...result });
    return (await ref.set({ uid, at: c.time(), box })).writeTime.toMillis();
  };
  let sent: number | undefined;
  try {
    if (request.act === "usual") {
      if (!allowed()) throw Error();
      sent = await write(await confirmFor(live!, request, name));
      return;
    }
    const explores = request.explore === true, order = explores ? { act: String(request.act), pc: request.pc } : orderOf(request);
    const pc = explores ? routeFor(live!, request, world).peer : virtualId(order.pc) ? undefined : target(live!, order.pc);
    const step = async (body: Record<string, unknown>) => {
      if (!allowed()) throw Error();
      if (!pc) return as(name, () => fileStep(body, owner, name, world, allowed));
      if (target(live!, order.pc) !== pc) throw Error();
      const reply = await as(name, () => through(pc, order.act === "copy" && request.overwrite !== true ? "edit" : "delete", "POST", "/api/jobs/phone-files", { owner, body }, "phone"));
      if (reply.status !== 200) throw Error();
      return reply.body as Awaited<ReturnType<typeof fileStep>>;
    };
    const first = explores ? await as(name, () => exploreOrder(live!, request, owner, name, world, allowed)) as Awaited<ReturnType<typeof fileStep>> : await step({ ...order, check: request.check, once: request.once, ...(request.overwrite !== undefined && { overwrite: request.overwrite }) });
    if (!allowed()) throw Error();
    if ("follow" in first) {
      const { follow, ...initial } = first;
      sent = await write(initial);
      let last = JSON.stringify(initial), at = Date.now(), advance = true;
      for (;;) {
        if (advance && !(await c.member(uid).get()).exists) throw Error();
        const reply = await step({ follow, act: order.act, advance });
        if (!("more" in reply)) throw Error();
        const { more, ...result } = reply;
        advance = !!more;
        if (result.state !== "running") { sent = await write(result); break; }
        if (Date.now() - at >= F.relayProgress && last !== JSON.stringify(result)) {
          sent = await write(result);
          last = JSON.stringify(result);
          at = Date.now();
        }
        await new Promise(resolve => setTimeout(resolve, 500));
      }
    } else sent = await write(first);
  } catch (e) {
    sent = await write({ state: sent ? "failed" : "refused", why: request.explore === true && e instanceof Unavailable ? e.message : "파일 관리 불가" });
  } finally {
    if (sent) await update(d => {
      const receipt = d.relay?.used.find(r => r.id === doc.id && r.uid === uid);
      if (receipt) receipt.sent = sent;
    });
  }
}

let unsubscribe: (() => void) | undefined;
const starting = new Set<string>();
let chain = Promise.resolve();
async function command(c: Cloud, doc: QueryDocumentSnapshot) {
  const { uid, box } = doc.data();
  // The creation time is assigned by Firestore, never by the sender.
  const remove = () => doc.ref.delete({ lastUpdateTime: doc.updateTime }).catch(e => {
    if (e.code !== 5 && e.code !== 9) throw e;
  });
  const phone = member(uid);
  if (!phone || typeof box !== "string" || box.length >= F.relayCommand) return remove();
  const request = unseal(phone.key, doc.ref.path, box);
  if (!request) return remove();
  const membership = await c.member(uid).get();
  if (!membership.exists) return remove();
  if (queries.has(doc.id)) return remove();
  if (managing.has(doc.id)) return;
  if (request.kind === "read" && (request.what === "download" || request.what === "explore")) {
    // Looking something up in a cloud or on another PC can take a while. Other questions do not wait for it.
    managing.add(doc.id);
    void answerRead(c, doc, request, uid, membership.readTime.toMillis()).catch(trouble).finally(() => managing.delete(doc.id));
    return;
  }
  if (request.kind === "read") return answerRead(c, doc, request, uid, membership.readTime.toMillis());
  const { card, kind, v } = request;
  const when = doc.createTime.toMillis();
  const accepted = await update(d => {
    const relay = relayOf(d), way = d.notify?.phone;
    if (!way?.list.some(p => p.relay?.uid === uid) || relay.used.some(r => r.id === doc.id)) return false;
    const limit = (way.minutes ?? 10) * 60_000;
    const age = membership.readTime.toMillis() - when;
    relay.used.push({ id: doc.id, uid, at: when, until: when + limit + F.relayDay, state: "refused", ...(kind === "backup" && request.tell === true && { tell: true }) });
    if (kind === "progress") {
      const mine = way.list.find(p => p.relay?.uid === uid && p.relay?.key === phone.key);
      if (!mine || v !== 1 || typeof request.on !== "boolean" || age < 0 || age > limit || typeof request.at !== "string" || !Number.isFinite(Date.parse(request.at))) return false;
      if (request.on) mine.running = true;
      else delete mine.running;
      relay.used.at(-1)!.state = "ok";
      return false;
    }
    if (kind === "files") return way.files === true && way.show === true && v === 1 && age >= 0 && age <= limit &&
      typeof request.at === "string" && Math.abs(membership.readTime.toMillis() - Date.parse(request.at)) <= limit &&
      way.list.some(p => p.relay?.uid === uid && p.relay?.key === phone.key);
    return way.run && request.pcs === undefined && request.not === undefined && age >= 0 && age <= limit && kind === "backup" && v === 1 &&
      typeof request.at === "string" && Number.isFinite(Date.parse(request.at)) &&
      typeof card === "string";
  });
  if (accepted && kind === "files") {
    await remove();
    managing.add(doc.id);
    void fileReply(c, doc, uid, phone.key, request).catch(trouble).finally(() => { managing.delete(doc.id); wake(); });
    return;
  }
  if (accepted && typeof card === "string") {
    let started: string | undefined, remote: string | undefined, why: string | undefined;
    try {
      const d = await read(), way = d.notify?.phone;
      const from = way?.list.find(p => p.relay?.uid === uid);
      if (!from || !way?.run) throw Error();
      const tell = request.tell === true;
      if (virtualId(card) || virtualId(request.pc)) {
        if (tell && virtualBusy(visibleWorld(), card)) throw new Unavailable(BUSY);
        const status = startVirtual(visibleWorld(), d, request.pc, card);
        if (status) virtualRuns.set(doc.id, status);
      } else {
        remote = target(d, request.pc);
        if (remote) started = await startThere(remote, card, from.name, tell);
        else if (d.jobs.some(j => j.id === card)) await run(card, uid, at => { started = at; });
      }
    } catch (e) { why = e instanceof Unavailable || request.tell === true && (e as Error).message === BUSY ? (e as Error).message : "백업 불가"; }
    await update(d => {
      const r = d.relay?.used.find(one => one.id === doc.id);
      if (!r) return;
      if (virtualRuns.has(doc.id)) r.state = "running";
      else if (started !== undefined) Object.assign(r, { card, remote, started, state: "running", sent: undefined });
      else r.why = why ?? "없는 백업";
    });
  }
  await remove();
}

let pending = false, working = false, alarm: NodeJS.Timeout | undefined;
function wake() {
  pending = true;
  if (working) return;
  working = true;
  void (async () => {
    while (pending) {
      pending = false;
      await sync();
    }
  })().catch(() => { trouble(); retry(wake); }).finally(() => { working = false; });
}

async function sync() {
  clearTimeout(alarm);
  const d = live, way = d?.notify?.phone;
  if (!d?.relay) return;
  const { pc, used } = d.relay;
  const now = Date.now();
  let next = Infinity;
  if (used.some(r => r.until <= now && (!member(r.uid) || r.expired))) {
    await update(data => {
      if (data.relay) data.relay.used = data.relay.used.filter(r => r.until > now || member(r.uid) && !r.expired);
    });
  }
  if (way && members().length) {
    const c = await cloud(way.key, pc);
    if (d !== live) return;
    next = await expireQueries(c, used, now);
    if (d !== live) return;
    if (!unsubscribe) unsubscribe = c.commands.onSnapshot(s => {
      for (const change of s.docChanges()) if (change.type === "added") {
        chain = chain.then(async () => {
          starting.add(change.doc.id);
          try { await command(c, change.doc); } finally { starting.delete(change.doc.id); wake(); }
        }).catch(() => {
          trouble();
          unsubscribe?.();
          unsubscribe = undefined;
          retry(wake);
        });
      }
    }, () => { unsubscribe = undefined; trouble(); retry(wake); });
    for (const r of used) {
      const phone = member(r.uid);
      if (!phone || starting.has(r.id) || managing.has(r.id) || r.expired) continue;
      if (r.state === "running" && !r.card) {
        // Only the command receipt survives a restart, never a virtual card.
        const state = virtualRuns.get(r.id)?.() ?? "failed";
        if (state !== "running") {
          await update(data => {
            const item = data.relay?.used.find(one => one.id === r.id);
            if (item) { item.state = state; delete item.sent; }
          });
          virtualRuns.delete(r.id);
          continue;
        }
      } else if (r.state === "running") {
        const status = d.state[r.card!];
        const peer = r.remote && d.pcs?.list.find(p => p.id === r.remote);
        const job = peer ? stateOf(peer.id)?.jobs?.find(j => j.id === r.card) : undefined;
        const entry = job?.log?.[0];
        const disconnected = !!r.remote && (!peer || !farView(peer).online);
        const done = r.remote ? disconnected || !job || (entry && entry.at !== r.started)
          : status?.startedAt !== r.started || status?.status !== "running";
        if (done) {
          await update(data => {
            const item = data.relay?.used.find(one => one.id === r.id);
            if (item) {
              const ok = r.remote ? !disconnected && entry?.ok : status?.startedAt === r.started && status?.status === "ok";
              item.state = ok ? "ok" : "failed";
              if (disconnected) item.why = offline;
              delete item.sent;
            }
          });
          continue;
        }
      }
      const ref = c.answers.doc(r.id);
      if (!r.sent) {
        const box = seal(phone.key, ref.path, { v: 1, state: r.state, why: r.why });
        const wrote = await ref.set({ uid: r.uid, at: c.time(), box });
        await update(data => {
          const item = data.relay?.used.find(one => one.id === r.id);
          if (item && item.state === r.state) item.sent = wrote.writeTime.toMillis();
        });
        const to = r.tell && way.list.find(p => p.relay?.uid === r.uid);
        if (to) void tellRan(way.key, to, r);
      } else if (r.sent > 0 && r.sent + F.relayDay <= now) {
        await ref.delete();
        await update(data => {
          const item = data.relay?.used.find(one => one.id === r.id);
          if (item && item.state !== "running") item.expired = true;
          else if (item) item.sent = -1;
        });
      } else if (r.sent > 0) next = Math.min(next, r.sent + F.relayDay);
    }
    // At the start its numbers are not known yet: that is told a moment later.
    if (!way.show || base) next = Math.min(next, await sayAlive(c, way.list, numbers()));
  }
  for (const r of used) if (r.until > now) next = Math.min(next, r.until);
  if (Number.isFinite(next)) alarm = setTimeout(wake, Math.min(2_147_483_647, Math.max(1, next - Date.now()))).unref();
}

const removing = new Set<string>();
function changed(d: Data) {
  const before = live?.notify?.phone, after = d.notify?.phone;
  if (!d.relay && !live) return;
  live = d;
  for (const id of virtualRuns.keys()) if (!d.relay?.used.some(r => r.id === id && member(r.uid))) virtualRuns.delete(id);
  if (before?.key.privateKey !== after?.key.privateKey || before?.key.project !== after?.key.project || before?.key.email !== after?.key.email || before?.list.some(p => p.relay) && !members().length) {
    unsubscribe?.();
    unsubscribe = undefined;
    for (const uid of progressTimers.keys()) stopProgress(uid);
    recovered = undefined;
    disconnect();
    previous.clear();
    forgetAlive();
  }
  for (const { key, uid } of d.relay?.leaving ?? []) {
    previous.delete(uid);
    if (removing.has(uid)) continue;
    removing.add(uid);
    const clean = async () => {
      await revoke(key, d.relay!.pc, uid);
      await update(data => {
        if (data.relay) data.relay.leaving = data.relay.leaving.filter(p => p.uid !== uid);
      });
      removing.delete(uid);
    };
    const attempt = () => void clean().catch(() => { trouble(); retry(attempt); });
    attempt();
  }
  for (const uid of progressTimers.keys()) if (!after?.show || !member(uid)) stopProgress(uid);
  watchPhone(relayWatching());
  if (!relayWatching()) {
    base = latest = undefined;
    if (members().length) schedule();
  }
  tellRunning(d);
  if (d.relay) wake();
}

const numbers = () => base && relayWatching() ? sumOf(base.pcs) : undefined;

// Switched off on purpose: the phones are told, so that they do not miss it. An update or a PC that goes off says nothing.
export async function leaveRelay() {
  const way = live?.notify?.phone;
  if (way && live?.relay && members().length) await sayAlive(await cloud(way.key, live.relay.pc), way.list, numbers(), true);
}

export function startRelay(start: Run) {
  run = start;
  runningFrom(() => live);
  onSlept(() => { if (members().length) wake(); });
  saved.add(changed);
  void read().then(d => {
    if (!live) changed(d);
    if (relayWatching()) shared.changed?.();
  }).catch(trouble);
}
