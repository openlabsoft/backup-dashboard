import { docking } from "./drill-dock";
import { Undone } from "./drill-box";
import { compareVersions, inDocker, type InDocker, NEWEST } from "./drill-kinds";
import { makerOf, readMaker } from "./drill-pack";
import { P4_FROM, RECIPES } from "./drill-recipes";
import { isPre } from "./pre";
import { fileOf } from "./steps";
import { read, readHistory } from "./store";
import type { Job } from "./types";

// With which version of its program a backup is tried out. It can be a newer one than made it, to see whether an update would go well, and never an older one: that could not read what is in it.
const HOLDS = 6 * 3600_000, FRESH = 10 * 60_000, WAIT = 15_000; // ms
const MOST = 100; // in the list
const held = new Map<InDocker, { at: number; its: Promise<string[]> }>();

const ask = async (url: string, method = "GET") => fetch(url, { method, signal: AbortSignal.timeout(WAIT) });
// The pages of Docker Hub tell which there are. That does not count toward what one address may download.
async function ofGitea(): Promise<string[]> {
  const page = async (n: number) => {
    const answer = await ask(`https://hub.docker.com/v2/repositories/gitea/gitea/tags?page_size=100&page=${n}`);
    if (!answer.ok) throw new Error(`Docker Hub: ${answer.status}`);
    return await answer.json() as { count: number; results: { name: string }[] };
  };
  const first = await page(1), more = await Promise.all(Array.from({ length: Math.min(50, Math.ceil(first.count / 100)) - 1 }, (_, n) => page(n + 2)));
  return [first, ...more].flatMap(({ results }) => results.map(({ name }) => name)).filter((name) => /^\d+\.\d+\.\d+$/.test(name));
}
// The maker lists the folders of all its programs. Only some have the server in them.
async function ofPerforce(): Promise<string[]> {
  const answer = await ask(`${P4_FROM}/`);
  if (!answer.ok) throw new Error(`Perforce: ${answer.status}`);
  const all = [...new Set([...(await answer.text()).matchAll(/href="r(\d\d\.\d)\/"/g)].map(([, name]) => name))];
  const there = await Promise.all(all.map(async (name) => (await ask(`${P4_FROM}/r${name}/bin.linux26x86_64/p4d`, "HEAD")).ok));
  return all.filter((_, n) => there[n]).map((name) => `20${name}`);
}
const ALL: Record<InDocker, () => Promise<string[]>> = { gitea: ofGitea, perforce: ofPerforce };
// The newest first. What could not be had is asked for again the next time.
function allOf(type: InDocker, holds = HOLDS): Promise<string[]> {
  const last = held.get(type);
  if (last && Date.now() - last.at < holds) return last.its;
  const its = ALL[type]().then((all) => [...new Set(all)].sort((a, b) => compareVersions(b, a)));
  held.set(type, { at: Date.now(), its });
  its.catch((e) => { if (held.get(type)?.its === its) held.delete(type); console.error("versions not read", type, e); });
  return its;
}

// at: which backup, else the newest. made: the version that made it. latest: the newest of all. why: there is no list.
export type Versions = { made?: string; latest?: string; versions: string[]; why?: string };
export async function versionsFor(id: string, at?: string): Promise<Versions> {
  const job = (await read()).jobs.find((j) => j.id === id);
  if (!job) throw new Error("없는 백업");
  const { type } = job;
  if (!inDocker(type)) return { versions: [] };
  const entries = await readHistory(id), entry = at ? entries.find((e) => e.at === at) : entries.find((e) => e.ok && !e.gone && !isPre(fileOf(e.message)));
  const maker = entry?.maker ?? await makerOf(job), made = maker && readMaker(type, maker).version;
  if (!made) return { versions: [], why: "프로그램 버전을 알 수 없음" };
  const all = await allOf(type).catch(() => null);
  return all?.length ? { made, latest: all[0], versions: all.filter((one) => compareVersions(one, made) > 0).slice(0, MOST) } : { made, versions: [], why: "버전 목록을 가져오지 못함" };
}

// The one that somebody chose for this card on the PC with that Docker, unless the backup was made by a newer one. When the newest is wanted and cannot be told, nothing else takes its place.
export async function usedFor(job: Job, pc: string, made: string): Promise<string> {
  const { version } = await docking(pc, job.id, undefined, true);
  if (version === NEWEST && inDocker(job.type)) {
    const [newest] = await allOf(job.type, FRESH).catch(() => []);
    if (!newest) throw new Undone("최신 버전을 알아내지 못함");
    if (compareVersions(newest, made) < 0) throw new Undone(`최신 버전 ${newest}이 백업의 ${made}보다 낮음`);
    return newest;
  }
  return version && inDocker(job.type) && RECIPES[job.type].versions.test(version) && compareVersions(version, made) > 0 ? version : made;
}
