import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";
import type { Link } from "./chain";
import { dataDir } from "./store";

// What is known about the backups of a card that keeps only what changed: which there were, what they need, and the list of files of the last ones. Lost notes do no harm: then the next one is a full one, and nothing older is deleted until enough new ones are there.
const KEEP = 30; // lists; an older backup is no longer built upon
const home = (job: string) => path.join(dataDir, "chains", job.replace(/[^\w-]/g, "_"));
const file = (job: string) => path.join(home(job), "links.json");
const listOf = (job: string, id: string) => path.join(home(job), `${id}.gz`);

export async function linksOf(job: string): Promise<Link[]> { // the oldest first
  try {
    return JSON.parse(await fs.readFile(file(job), "utf8")) as Link[];
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") console.error("notes of the backups not read", job, e);
    return [];
  }
}

let line: Promise<unknown> = Promise.resolve();
export function change<T>(job: string, work: (links: Link[]) => T | Promise<T>): Promise<T> {
  const mine = line.then(async () => {
    const links = await linksOf(job), before = JSON.stringify(links), result = await work(links);
    if (JSON.stringify(links) === before) return result;
    await fs.mkdir(home(job), { recursive: true });
    const fresh = `${file(job)}.new`;
    await fs.writeFile(fresh, JSON.stringify(links));
    await fs.rename(fresh, file(job));
    return result;
  });
  line = mine.catch(() => {});
  return mine;
}

// A backup gets its name at one of the places. list: of all its files, written with the first.
export const named = (job: string, link: Link, name: string, list: string) => change(job, async (links) => {
  const known = links.find((l) => l.id === link.id);
  if (known) return void (known.names.includes(name) || known.names.push(name));
  await fs.mkdir(home(job), { recursive: true });
  await fs.writeFile(listOf(job, link.id), await promisify(gzip)(list));
  links.push({ ...link, names: [name] });
  for (const old of links.slice(0, -KEEP)) await fs.rm(listOf(job, old.id), { force: true });
});

// What a test found out about one file. Nothing is built upon a broken one, and the next backup is a full one.
export const judged = (job: string, name: string, broken: boolean) => change(job, (links) => {
  const link = links.find((l) => l.names.includes(name));
  if (!link || !!link.bad?.includes(name) === broken) return;
  link.bad = broken ? [...link.bad ?? [], name] : link.bad!.filter((one) => one !== name);
  if (!link.bad.length) delete link.bad;
}).catch((e) => console.error("not written down", job, name, e));

// Those of which nothing is left anywhere, and that nobody needs.
export const forget = (job: string, there: Set<string>) => change(job, async (links) => {
  const left = new Set(links.filter((l) => l.names.some((n) => there.has(n))).flatMap((l) => [l.id, ...l.needs]));
  for (const link of links.splice(0)) if (left.has(link.id)) links.push(link); else await fs.rm(listOf(job, link.id), { force: true });
});

export const readLines = (job: string, id: string) => fs.readFile(listOf(job, id)).then((data) => promisify(gunzip)(data)).then((data) => data.toString(), () => undefined);
