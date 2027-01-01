import { inStore, inZip, packNo, storeIn, written, zipOf } from "@/lib/explore-path";
import type { ExploreAsk, ExploreEntry, ExplorePage, ExploreStep } from "@/lib/explore-types";
import { ask } from "../ask";

// Where a path that was typed leads to: a folder, or the folder of a file with the file chosen in it.
export const inCloud = (path: string) => path.startsWith("cloud:");
type Goal = { path: string; chosen?: string };
const NONE = "없는 경로", PAGES = 20; // PAGES: that are gone through for one name
const list = (pc: string, body: ExploreAsk) => ask<ExplorePage>("/api/explore/list", "POST", body, pc);

// What has just this name. Windows does not tell big letters from small ones.
async function named(pc: string, path: string, name: string): Promise<{ page: ExplorePage; one?: ExploreEntry }> {
  const same = (one: ExploreEntry) => one.name.toLowerCase() === name.toLowerCase();
  let page = await list(pc, { path, word: name });
  const first = page, its = page.entries.filter(same);
  for (let i = 1; page.next && !its.some((one) => one.name === name) && i < PAGES; i++) its.push(...(page = await list(pc, { path, word: name, after: page.next })).entries.filter(same));
  return { page: first, one: its.find((one) => one.name === name) ?? its[0] };
}

// raw: as it was typed; now: the path that is open, and way: to it; windows: what kind of PC it is.
export async function resolve(raw: string, pc: string, now: string, way: ExploreStep[], windows: boolean): Promise<Goal> {
  const text = raw.trim().replace(/^["']+|["']+$/g, "").trim(), zip = zipOf(now);
  if (zip && !inCloud(zip.zip) && text === written(now)) return { path: now };
  if (inCloud(zip?.zip ?? now) && !/^([a-z]:|\\\\)/i.test(text) && (windows || !text.startsWith("/"))) return below(text, pc, way);
  const plain = /^[a-z]:$/i.test(text) ? `${text}\\` : text, path = /^[a-z]:/.test(plain) ? plain[0].toUpperCase() + plain.slice(1) : plain;
  // In one of two stores with the same folder it stays in that one.
  const store = storeIn(zip?.zip ?? now), called = (at: string) => (store === undefined ? at : inStore(store, at));
  try { return { path: (await list(pc, { path: called(path) })).path }; } catch (e) {
    const why = (e as Error).message;
    if (why === "폴더가 없음" || why === "파일이나 폴더가 없음") throw new Error(NONE);
    if (why !== "폴더가 아님") throw e;
  }
  // A way that goes on in a zip.
  const [, pack, rest] = /^(.+?\.zip(?:\.age)?(?:\.001)?)[\\/]+(.+?)[\\/]*$/i.exec(path) ?? [];
  if (pack) return within(pc, called(pack), rest.split(/[\\/]+/));
  const cut = Math.max(path.lastIndexOf("/"), /^([a-z]:|\\\\)/i.test(path) ? path.lastIndexOf("\\") : -1), { page, one } = await named(pc, called(path.slice(0, cut + 1)), path.slice(cut + 1));
  if (!one) throw new Error(NONE);
  return { path: page.path, chosen: one.path };
}

async function within(pc: string, zip: string, names: string[]): Promise<Goal> {
  for (const way of [names, names.slice(0, -1)]) try {
    const { path } = await list(pc, { path: inZip(zip, way.join("/")) });
    return { path, ...(way !== names && { chosen: inZip(zip, names.join("/")) }) };
  } catch (e) { if (!["폴더가 아님", "파일이나 폴더가 없음"].includes((e as Error).message)) throw e; }
  throw new Error(NONE);
}

// In a cloud the folders have names and no path: they are followed down from the last one on the way that is named as it is written, else from the store or the top of the account.
async function below(text: string, pc: string, way: ExploreStep[]): Promise<Goal> {
  const names = text.split(/[\\/]+/).filter(Boolean), store = way.findLast((one) => !one.path.includes("|")), from = way.findIndex((one) => one.name === names[0]);
  let path = (store ?? way[0])?.path;
  for (let i = from; from >= 0 && names.length && way[i]?.name === names[0]; i++) { path = way[i].path; names.shift(); }
  if (!path) throw new Error(NONE);
  for (const [i, name] of names.entries()) {
    const { one } = await named(pc, path, name);
    if (!one || (!one.folder && packNo(one.name) !== "" && i < names.length - 1)) throw new Error(NONE);
    if (!one.folder && i < names.length - 1) return within(pc, one.path, names.slice(i + 1));
    if (!one.folder) return { path, chosen: one.path };
    path = one.path;
  }
  return { path };
}
