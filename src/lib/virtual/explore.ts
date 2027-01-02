import { googleLink, webLink } from "../cloud-link";
import { all, byEgg, compare, insideNo, type No, NOT_OURS, ONLY_COPY, ONLY_DROP, OUTSIDE, pageOf, plain, RENAME, RUNS, type Sorted, sortOf, TO_PERMANENT, WITHIN } from "../explore-lines";
import { zipOf } from "../explore-path";
import type { ExploreAbout, ExploreCard, ExploreCheck, ExploreCloud, ExploreEntry, ExploreFile, ExploreFound, ExploreLinks, ExplorePage, ExploreRoots, ExploreStep, ExploreStore } from "../explore-types";
import { folderName } from "../folder-name";
import { STORE_PLACE } from "../places";
import { cloudName, fileOf } from "../steps";
import type { DepotView } from "../types";
import { mailOn } from "../virtual-id";
import { filesOn, shelves } from "./disks";
import { depotsOf } from "./stores";
import { freeOf, isBusy, type Pc, pcOf, subOf, w, type World } from "./world";

// The disks of a virtual PC for the backup file explorer, as explore.ts tells those of a real one. Only its stores and backup files are of the virtual world; the few other things are made up here, to have something that can only be looked at.
type Body = Record<string, unknown>;
type Node = { path: string; name: string; up?: Node; folder: boolean; bytes: number | null; at: string | null; file?: ExploreFile; no?: No; kids: Node[] };
type Shop = { depot: DepotView; top: Node; role: "backup" | "permanent"; cloud?: ExploreCloud; no?: string };
type Account = { top: Node; cloud: ExploreCloud }; // a whole cloud, with its stores as folders in it
type Tree = { mark: string; made: Set<string>; roots: Node[]; by: Map<string, Node>; shops: Shop[]; accounts: Account[] };
const NOT = "가상 PC에서는 안 됨";
// A scene can have millions of files, and here each of them is made: more would take all memory of the program. MOST: of one PC, HELD: of all that are kept ready.
const MOST = 50_000, HELD = 100_000, TOO_MANY = "가상 백업 파일이 5만 개를 넘어 탐색기에서 볼 수 없음";
const OTHERS: [string, number][] = [["C:\\Windows\\notepad.exe", 360_448], ["C:\\Users\\virtual\\Documents\\메모.txt", 1_204], ["C:\\Users\\virtual\\Pictures\\사진.jpg", 3_145_728], ["D:\\프로젝트\\기획서.docx", 482_112], ["E:\\copy\\메모.txt", 820]];
const IN_CLOUD: [string, string, number][] = [["문서", "회의록.docx", 58_204], ["사진", "여행.jpg", 2_310_144]];

const trees = new WeakMap<World, Map<string, Tree>>(), made = new WeakMap<World, Map<string, string[]>>(); // made: new folders, by the PC
const text = (value: unknown) => (typeof value === "string" ? value : "");
const madeOn = (pc: string) => { let its = made.get(w); if (!its) made.set(w, its = new Map()); let own = its.get(pc); if (!own) its.set(pc, own = []); return own; };

function treeOf(pc: Pc): Tree {
  let known = trees.get(w);
  if (!known) trees.set(w, known = new Map());
  if (filesOn(pc.id) > MOST) { known.delete(pc.id); throw new Error(TOO_MANY); }
  const shelf = shelves(pc.id), mark = `${shelf.mark} ${madeOn(pc.id).join("|")}`, was = known.get(pc.id);
  if (was?.mark === mark) return was;
  const by = new Map<string, Node>(), roots: Node[] = [];
  const root = (path: string, name: string) => { const node: Node = { path, name, folder: true, bytes: null, at: null, kids: [] }; by.set(plain(path), node); roots.push(node); return node; };
  const pathOf = (up: Node, name: string) => (up.path.startsWith("cloud:") ? `${up.path}${up.path.includes("|") ? "/" : "|"}${name}` : `${up.path}${up.path.endsWith("\\") ? "" : "\\"}${name}`);
  const inside = (up: Node, name: string): Node => {
    const path = pathOf(up, name), had = by.get(plain(path));
    if (had) return had;
    const node: Node = { path, name, up, folder: true, bytes: null, at: null, kids: [] };
    by.set(plain(path), node);
    up.kids.push(node);
    return node;
  };
  const folderAt = (path: string) => { const [drive, ...parts] = path.split("\\").filter(Boolean), top = by.get(plain(`${drive}\\`)); return top && parts.reduce(inside, top); };
  for (const disk of pc.disks) if (!disk.cloud) root(`${disk.name}\\`, disk.name);
  const accounts: Account[] = [], accountOf = (cloud: ExploreCloud) => {
    const was = accounts.find((one) => one.cloud.kind === cloud.kind);
    if (was) return was.top;
    const top = root(`cloud:@${cloud.kind}`, cloud.account ?? "virtual");
    accounts.push({ top, cloud });
    for (const [dir, name, bytes] of IN_CLOUD) Object.assign(inside(inside(top, dir), name), { folder: false, bytes, at: "2026-12-01T09:00:00.000Z" });
    return top;
  };
  const shops = depotsOf(pc).flatMap((depot): Shop[] => {
    const its = { depot, role: depot.copy ? "permanent" as const : "backup" as const };
    if (!depot.drive) { const top = folderAt(depot.dest); return top ? [{ ...its, top }] : []; }
    const cloud: ExploreCloud = { kind: depot.drive.s3?.kind ?? "google", account: mailOn(pc.id) }, up = accountOf(cloud), top: Node = { path: `cloud:${depot.id}`, name: depot.title, up, folder: true, bytes: null, at: null, kids: [] };
    by.set(plain(top.path), top);
    up.kids.push(top);
    return [{ ...its, top, cloud, ...(depot.drive.connection !== "ok" && { no: `${cloudName(depot.drive)} 연결 안 됨` }) }];
  });
  for (const [path, bytes] of OTHERS) { const cut = path.lastIndexOf("\\"), up = folderAt(path.slice(0, cut)); if (up) Object.assign(inside(up, path.slice(cut + 1)), { folder: false, bytes, at: "2026-12-01T09:00:00.000Z" }); }
  for (const path of madeOn(pc.id)) { const [cloud, rest] = path.split("|"), top = by.get(plain(cloud)); if (path.startsWith("cloud:")) { if (top) rest?.split("/").reduce(inside, top); } else folderAt(path); }

  const nth = new Map<string, number>(); // the files come with the newest first
  for (const file of shelf.files) {
    const job = w.jobs.get(file.job), shop = shops.find((s) => s.depot.id === file.depot), copy = file.place.startsWith(STORE_PLACE);
    if (!job || !shop || !file.dir) continue;
    const up = shop.cloud ? inside(shop.top, subOf(job)) : folderAt(file.dir), said = file.entry?.message ?? "", parts = Number(/(\d+)개로 나눠/.exec(said)?.[1]) || undefined, n = (nth.get(`${file.job} ${file.place}`) ?? 0) + 1;
    if (!up) continue;
    nth.set(`${file.job} ${file.place}`, n);
    const card: ExploreCard = { id: job.id, name: job.name, type: job.type };
    const no: No = isBusy(job) ? all(RUNS) : { rename: RENAME, ...(file.no && { delete: file.no, move: file.no.replace("삭제 불가", "이동 불가") }) };
    Object.assign(inside(up, file.name), { folder: false, bytes: file.bytes, at: file.at ?? null, no, file: { card, place: file.place, name: file.name, copy, shape: !copy && parts ? "split" : /폴더에 저장/.test(said) ? "folder" : "whole", ...(file.depot && { depot: file.depot }), ...(file.at && { at: file.at }), ...(!copy && { nth: n }), ...(!copy && parts && { parts }), ...(!copy && file.entry && { main: fileOf(said) }), ...(file.drill && { drill: file.drill }) } satisfies ExploreFile });
  }
  const tree = { mark, made: new Set(madeOn(pc.id)), roots, by, shops, accounts };
  known.delete(pc.id);
  let held = by.size;
  for (const one of known.values()) held += one.by.size;
  for (const [id, one] of known) { if (held <= HELD && known.size < 30) break; known.delete(id); held -= one.by.size; }
  known.set(pc.id, tree);
  return tree;
}

const under = (node: Node): Node[] => node.kids.flatMap((kid) => [kid, ...under(kid)]);
const chain = (node: Node): Node[] => (node.up ? [...chain(node.up), node] : [node]);
const accountIn = ({ accounts }: Tree, node: Node) => { const [top] = chain(node); return accounts.find((one) => one.top === top); };
const shopOf = (tree: Tree, node: Node) => chain(node).toReversed().flatMap((n) => tree.shops.find((s) => s.top === n) ?? [])[0];
const nodeAt = (tree: Tree, raw: unknown) => {
  const path = text(raw), node = tree.by.get(plain(path)) ?? tree.by.get(plain(path.replace(/\\+$/, "")));
  if (!node) throw new Error("파일이나 폴더가 없음");
  const its = accountIn(tree, node)?.top === node ? tree.shops.filter((s) => s.top.up === node) : [], why = shopOf(tree, node)?.no ?? (its.length && its.every((s) => s.no) ? its[0].no : undefined);
  if (why) throw new Error(why);
  return node;
};
const dropNo = (shop?: Shop) => (!shop ? OUTSIDE : shop.role === "backup" ? TO_PERMANENT : "");
const cardsIn = (node: Node) => [...new Map(node.kids.flatMap(({ file }) => (file ? [[file.card.id, file.card] as const] : []))).values()];

// Only what was made here can be empty.
const mayGo = (tree: Tree, { path, kids }: Node) => !kids.length && tree.made.has(path) && !path.startsWith("cloud:");
const entryOf = (tree: Tree, node: Node): ExploreEntry => { const its = lineIn(tree, node); return mayGo(tree, node) ? { ...its, no: { ...all(ONLY_DROP), delete: undefined } } : its; };
function lineIn(tree: Tree, node: Node): ExploreEntry {
  const shop = shopOf(tree, node), { path, name, folder, bytes, at, file, no } = node, line = { path, name, folder, bytes, at };
  if (file) return { ...line, file, no };
  if (!shop) return { ...line, no: all(OUTSIDE), ...(folder && { drop: OUTSIDE }) };
  if (!folder) return { ...line, no: all(NOT_OURS) };
  const its = under(node).filter((n) => !n.folder), files = its.filter((n) => n.file), inner = { backups: files.length, others: its.length - files.length, bytes: its.reduce((n, one) => n + (one.bytes ?? 0), 0) }, cards = cardsIn(node), top = shop.top === node;
  const why = insideNo(inner, () => files.some((n) => n.no?.copy === RUNS), () => (top ? ONLY_COPY.store : shop.role === "backup" && cards.length ? ONLY_COPY.home : ""));
  return { ...line, bytes: inner.bytes, ...(top && { store: { role: shop.role, shared: true, name: shop.depot.title } }), ...(cards.length && { cards }), inside: { backups: inner.backups, others: inner.others }, no: why, drop: dropNo(shop) };
}

function roots(pc: Pc): ExploreRoots {
  const tree = treeOf(pc), roomOf = (id: string) => { const disk = pc.disks.find((d) => d.id === id), free = disk && freeOf(disk, pc.id); return { total: disk?.total ?? null, free: free ?? null, used: disk ? disk.total - free! : null }; };
  const stores = tree.shops.map(({ depot, top, role, cloud, no }): ExploreStore => ({
    path: top.path, id: depot.id, name: depot.title, role, shared: true, at: depot.drive ? (depot.drive.s3 ? depot.drive.folder : "") : depot.dest, ...(cloud && { cloud }), ...(no && { no }),
    ...(cloud && { top: accountIn(tree, top)!.top.path, sub: `${depot.title}/` }),
    cards: [...new Map(under(top).flatMap((n) => cardsIn(n).map((c) => [c.id, c] as const))).values()], ...roomOf(cloud ? `cloud ${cloud.kind}` : top.path.slice(0, 2)), used: under(top).reduce((n, one) => n + (one.file ? one.bytes ?? 0 : 0), 0),
  }));
  return { whole: true, stores, drives: [
    ...pc.disks.filter((d) => !d.cloud).map((d) => ({ path: `${d.name}\\`, name: d.name, ...roomOf(d.id) })),
    ...tree.accounts.map(({ top, cloud }) => { const its = tree.shops.filter((s) => s.top.up === top), no = its.every((s) => s.no) && its[0].no; return { path: top.path, name: cloudName(its[0].depot.drive), cloud, same: `${cloud.kind} ${cloud.account}`, ...roomOf(`cloud ${cloud.kind}`), ...(no && { no }) }; }),
  ] };
}

type Line = Sorted & { node: Node };
const lineOf = (node: Node): Line => ({ path: node.path, name: node.name, at: node.at ?? undefined, line: node.folder, size: node.bytes ?? -1, card: node.file?.card.name ?? "", node });
function list(pc: Pc, body: Body): ExplorePage {
  const tree = treeOf(pc), node = nodeAt(tree, body.path), shop = shopOf(tree, node);
  if (!node.folder || node.file) throw new Error(node.file?.shape === "folder" ? WITHIN : "폴더가 아님");
  const word = plain(text(body.word)), fits = (n: Node) => (!word || plain(n.name).includes(word)) && (body.pick !== true || (n.folder && !n.file)), eggs = body.eggs === true && !!shop, order = compare(sortOf(body.sort), body.down === true);
  const lines = eggs ? [...node.kids.filter((n) => n.folder && fits(n)).map(lineOf).sort(compare("name", false)), ...under(node).flatMap((n) => (n.file && fits(n) ? [{ ...lineOf(n), file: n.file }] : [])).sort(byEgg)]
    : (body.deep === true && word ? under(node) : node.kids).filter(fits).map(lineOf).sort(order);
  const { items, next } = pageOf(lines, body.after), all = chain(node), account = shop ? undefined : accountIn(tree, node)?.cloud, way = all.map(({ path, name }): ExploreStep => ({ path, name }));
  return {
    path: node.path, name: node.name, way, up: way.at(-2)?.path ?? null, entries: items.map((line) => entryOf(tree, line.node)), total: lines.length, ...(next && { next }),
    ...(shop && { store: { path: shop.top.path, name: shop.depot.title, role: shop.role, shared: true, ...(shop.cloud && { cloud: shop.cloud }) } }),
    ...(account && { cloud: account }), make: account ? OUTSIDE : "", drop: dropNo(shop), into: account ? "클라우드 폴더는 설정에서만 저장소로 연결 가능" : shop ? (shop.top === node ? "이미 저장소" : "이미 저장소 안에 있는 폴더") : !node.up ? "드라이브 맨 위는 저장소로 설정 불가. 안에 있는 폴더만 가능" : tree.shops.some((s) => chain(s.top).includes(node)) ? "안에 저장소가 있는 폴더" : "",
  };
}
function find(pc: Pc, body: Body): ExploreFound {
  const tree = treeOf(pc), id = text(body.job), name = text(body.name), place = text(body.place), called = place.startsWith(STORE_PLACE) ? place.slice(STORE_PLACE.length) : place, job = w.jobs.get(id);
  const shop = tree.shops.find((s) => s.depot.id === called || s.depot.id === (job?.placeId === place || place === "first" ? job?.depot?.id : job?.stores?.find((one) => one.id === called || called.startsWith(`${one.id} `))?.depot?.id));
  if (!shop) throw new Error("없는 저장 위치");
  if (shop.no) throw new Error(shop.no);
  const its = under(shop.top).filter((n) => n.file?.card.id === id), one = name ? its.find((n) => n.name === name) : its[0];
  if (name && !one) throw new Error("백업 파일이 저장 위치에 없음");
  return { path: one?.up?.path ?? shop.top.path, ...(name && { entry: entryOf(tree, one!) }) };
}
function about(pc: Pc, body: Body): ExploreAbout {
  const tree = treeOf(pc), node = nodeAt(tree, body.path), entry = entryOf(tree, node), its = under(node), files = its.filter((n) => !n.folder), cloud = accountIn(tree, node)?.cloud, disk = pc.disks.find((d) => d.id === (cloud ? `cloud ${cloud.kind}` : node.path.slice(0, 2)));
  return { entry, files: node.folder ? files.length : null, folders: node.folder ? its.length - files.length : null, bytes: node.folder ? files.reduce((n, f) => n + (f.bytes ?? 0), 0) : node.bytes, ...(node.at && { made: node.at }), ...(disk && { drive: { name: disk.name, total: disk.total, free: freeOf(disk, pc.id) } }), cards: entry.cards ?? (entry.file ? [entry.file.card] : []) };
}
// As of a real cloud, but with made-up names: there is nothing behind it.
function link(pc: Pc, body: Body): ExploreLinks {
  const tree = treeOf(pc);
  return { texts: (Array.isArray(body.paths) ? body.paths : []).map((raw) => {
    const node = nodeAt(tree, raw), cloud = accountIn(tree, node)?.cloud, id = `virtual-${Buffer.from(node.path).toString("hex").slice(-24)}`, file = !!node.file || !node.folder;
    if (!cloud) return node.path;
    const { kind } = cloud;
    const url = kind === "google" ? googleLink(id, file) : kind === "onedrive" ? `https://onedrive.live.com/?id=${id}` : webLink({ kind, region: "ap-northeast-2", bucket: "virtual" }, chain(node).slice(1).map((n) => n.name).join("/"), file);
    if (!url) throw new Error("URL을 알 수 없음");
    return url;
  }) };
}
function folder(pc: Pc, body: Body): ExploreStep {
  const tree = treeOf(pc), node = nodeAt(tree, body.path), name = folderName(body.name);
  if (!node.folder) throw new Error("폴더가 아님");
  if (accountIn(tree, node) && !shopOf(tree, node)) throw new Error(OUTSIDE);
  if (node.kids.some((n) => plain(n.name) === plain(name))) throw new Error("같은 이름이 이미 있음");
  const path = node.path.startsWith("cloud:") ? `${node.path}${node.path.includes("|") ? "/" : "|"}${name}` : `${node.path}${node.path.endsWith("\\") ? "" : "\\"}${name}`;
  madeOn(pc.id).push(path);
  return { path, name };
}
// What is to be moved, copied or deleted, and where to, see explore-moves.ts. The files then go the way of the virtual cards; each lies in the one folder of its card there, and folders stay.
function check(pc: Pc, body: Body): ExploreCheck {
  const tree = treeOf(pc), node = body.to === undefined ? undefined : nodeAt(tree, body.to), shop = node && shopOf(tree, node), homes = Object.fromEntries([...w.jobs.values()].map((job) => [job.id, subOf(job)]));
  const its = (Array.isArray(body.paths) ? body.paths : []).map((path) => nodeAt(tree, path)), no = all(NOT);
  const held = shop ? under(shop.top).filter((n) => n.file) : [], disk = shop && pc.disks.find((d) => d.id === (shop.cloud ? `cloud ${shop.cloud.kind}` : shop.top.path.slice(0, 2)));
  return {
    items: its.filter((n) => !n.folder).map((n) => {
      const here = !!shop && n.file?.depot === shop.depot.id, there = here ? undefined : held.find((one) => one.name === n.name && one.file!.card.id === n.file?.card.id);
      return { entry: entryOf(tree, n), rel: "", ...(here && { here }), ...(there && { there: { bytes: there.bytes, at: there.at ?? "" } }) };
    }),
    folders: its.filter((n) => n.folder).map((n) => ({ path: n.path, name: n.name, files: 0, bytes: 0, cards: cardsIn(n), no: mayGo(tree, n) ? { ...no, delete: undefined } : no })),
    ...(node && { goal: { no: node.folder ? dropNo(shop) : "폴더가 아님", title: shop?.top === node ? shop.depot.title : node.name, ...(shop && { depot: shop.depot.id, ...(shop.cloud && { cloud: shop.cloud }) }), sub: shop ? chain(node).slice(chain(shop.top).length).map((n) => n.name).join("/") : "", homes, free: disk ? freeOf(disk, pc.id) ?? null : null } }),
  };
}

function carry(pc: Pc, body: Body) {
  const tree = treeOf(pc), its = (Array.isArray(body.paths) ? body.paths : []).map((path) => nodeAt(tree, path)), own = madeOn(pc.id);
  if (text(body.to) || its.some((n) => !mayGo(tree, n))) throw new Error(NOT);
  for (const { path } of its) own.splice(own.indexOf(path), 1);
  return { ok: true };
}

export function exploreAnswer(id: string, what: string, body: Body): unknown {
  if (zipOf(body.path) || what === "inside") throw new Error("가상 백업 파일은 열어 보기 불가");
  if (what === "compare") throw new Error("가상 백업 파일은 비교 불가");
  const pc = pcOf(id), ways: Record<string, (pc: Pc, body: Body) => unknown> = { roots, list, find, about, link, folder, check, carry };
  if (!pc || !Object.hasOwn(ways, what)) throw new Error(NOT); // a virtual card that is on no PC has no disk either
  return ways[what](pc, body);
}
