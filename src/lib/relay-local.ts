import { randomUUID } from "node:crypto";
import type { Cloud } from "./relay-cloud";

// The documents that the phones of the IP way read, in the shape of those in Firestore but only in the memory of this PC: nothing of them leaves the home network. What relay.ts writes is the same for both ways.
type Stamp = { n: number; toMillis: () => number };
type Doc = { uid: string; data: Record<string, unknown>; created: Stamp; updated: Stamp };
type When = { lastUpdateTime?: unknown };
export type Told = Record<string, unknown> & { doc: string };

let turn = 0;
const stamp = (): Stamp => { const at = Date.now(); return { n: ++turn, toMillis: () => at }; };
const fault = (code: number) => Object.assign(new Error("local document"), { code }); // the numbers of Firestore: 5 is not there, 6 is there already, 9 was changed meanwhile

export const run = randomUUID(); // another one after every start: what a phone has counted before is of no use then
const docs = new Map<string, Doc>();
const waiting = new Map<string, Set<() => void>>();

export function stir(uid: string) {
  for (const go of waiting.get(uid) ?? []) go();
}
// Resolves once something is new for this phone, or when the time is up.
export const news = (uid: string, most: number, closed: AbortSignal) => new Promise<void>((done) => {
  const all = waiting.get(uid) ?? new Set();
  waiting.set(uid, all);
  const end = () => {
    clearTimeout(timer);
    closed.removeEventListener("abort", end);
    all.delete(end);
    if (!all.size && waiting.get(uid) === all) waiting.delete(uid);
    done();
  };
  const timer = setTimeout(end, most);
  all.add(end);
  closed.addEventListener("abort", end);
  if (closed.aborted) end();
});

const STATE = /\/phones\/([^/]+)\/state\//;
function put(path: string, data: Record<string, unknown>, fresh = false) {
  const old = docs.get(path), updated = stamp();
  if (fresh && old) throw fault(6);
  const uid = STATE.exec(path)?.[1] ?? String(data.uid);
  docs.set(path, { uid, data, created: old?.created ?? updated, updated });
  if (!path.includes("/commands/")) stir(uid);
  return { writeTime: updated };
}
function same(path: string, when?: When) {
  const old = docs.get(path);
  if (when?.lastUpdateTime && !old) throw fault(5);
  if (when?.lastUpdateTime && old!.updated !== when.lastUpdateTime) throw fault(9);
  return old;
}
function remove(path: string, when?: When) {
  same(path, when);
  docs.delete(path);
  return { writeTime: stamp() };
}

const refOf = (path: string) => ({
  path, id: path.slice(path.lastIndexOf("/") + 1),
  set: async (data: Record<string, unknown>) => put(path, data),
  update: async (data: Record<string, unknown>, when?: When) => {
    const old = same(path, when);
    if (!old) throw fault(5);
    return put(path, { ...old.data, ...data });
  },
  delete: async (when?: When) => remove(path, when),
  get: async () => ({ exists: true, readTime: stamp() }), // whether a phone is still connected is known here at first hand
  collection: (name: string) => listOf(`${path}/${name}`),
});
const under = (path: string) => [...docs.keys()].filter((one) => one.startsWith(`${path}/`) && !one.slice(path.length + 1).includes("/"));
const snapshot = (path: string) => {
  const { data, created, updated } = docs.get(path)!;
  return { id: path.slice(path.lastIndexOf("/") + 1), ref: refOf(path), data: () => data, createTime: created, updateTime: updated };
};
const listOf = (path: string) => ({
  path, doc: (id: string) => refOf(`${path}/${id}`),
  listDocuments: async () => under(path).map(refOf),
  select: () => ({ get: async () => ({ docs: under(path).map(snapshot) }) }),
});

type Ref = ReturnType<typeof refOf>;
function batch() {
  const all: (() => { writeTime: Stamp })[] = [];
  return {
    create: (ref: Ref, data: Record<string, unknown>) => all.push(() => put(ref.path, data, true)),
    set: (ref: Ref, data: Record<string, unknown>) => all.push(() => put(ref.path, data)),
    delete: (ref: Ref, when?: When) => all.push(() => remove(ref.path, when)),
    commit: async () => all.map((go) => go()),
  };
}

const made = new Map<string, Cloud>();
export function localCloud(pc: string): Cloud {
  const root = `pcs/${pc}`;
  if (!made.has(pc)) made.set(pc, {
    db: { batch }, auth: {}, commands: listOf(`${root}/commands`), answers: listOf(`${root}/answers`),
    member: (uid: string) => refOf(`${root}/phones/${uid}`), time: () => Date.now(), close: async () => [],
  } as unknown as Cloud);
  return made.get(pc)!;
}

// A command of a phone, as it would lie in Firestore. Nothing for one that is there already.
export function localCommand(pc: string, uid: string, id: string, box: string) {
  const path = `pcs/${pc}/commands/${id}`;
  if (docs.has(path)) return;
  put(path, { uid, box });
  return snapshot(path);
}

// What is new for a phone since the number that it has.
export function since(uid: string, after: number): { rev: number; docs: Told[] } {
  const found = [...docs].filter(([path, doc]) => doc.uid === uid && doc.updated.n > after && !path.includes("/commands/"));
  return { rev: turn, docs: found.map(([path, { data }]) => ({ ...data, uid: undefined, doc: path })) };
}

export function forgetLocal(uid: string) {
  for (const [path, doc] of docs) if (doc.uid === uid) docs.delete(path);
  stir(uid);
}