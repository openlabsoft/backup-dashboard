import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { always, Cancelled, check, count, signal } from "./cancel";
import { borrowDocker, docker } from "./docker";
import { type BoxKept, type BoxSeen, type DockFacts, type DockLook, DOCKER_OFF, type Boxed, dockWhy, isBoxed, NO_DOCKER } from "./drill-kinds";
import { type Recipe, RECIPES, SERVE } from "./drill-recipes";
import { type Item, tarOf } from "./drill-tar";
import { FIXED } from "./fixed";
import { log, mask } from "./log";
import { reason } from "./remote";
import { dataDir } from "./store";

// The program of a backup in a container of its own, for as long as a restore drill takes. Everything goes through the command of Docker, files too, so nothing of this PC is opened to the container.
// It has no network at all, opens no port and gets nothing but copies. What is ever taken away carries the label of this dashboard: no other container, image or volume is touched.
const OWN = createHash("sha256").update(`${os.hostname()}\0${dataDir}`).digest("hex").slice(0, 12);
const LABEL = `backup-dashboard.drill=${OWN}`;
const IMAGES = `backup-dashboard-drill-${OWN}`; // what was downloaded for a drill is called this, so it is known from what was there before
const mark = path.join(dataDir, "drill-box"); // there while something of ours may be in Docker

// keep: it may stay at the end, see close(); card: whose it is then, as only one of each stays.
export type Spec = { type: Boxed; version: string; platform?: string; size: number; hours: number; keep?: boolean; card?: string; options: Record<string, string> };
// Nothing was learned about the backup: Docker, the line or the download failed.
export class Undone extends Error {}

type Said = { code: number; output: string };
// One command of Docker. Nothing it says is written to the log: it can hold what is in a backup.
function run(args: string[], { input, line, timeout }: { input?: Readable; line?: (text: string) => void; timeout?: number } = {}): Promise<Said> {
  check();
  const stop = signal(), { file, args: words, env } = docker(args);
  const child = spawn(file, words, { windowsHide: true, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, ...env } });
  let output = "", late = false;
  const take = (text: string) => { output = (output + text).slice(-64_000); };
  child.stderr.setEncoding("utf8").on("data", take);
  if (line) createInterface({ input: child.stdout }).on("line", (text) => { take(`${text}\n`); line(text); });
  else child.stdout.setEncoding("utf8").on("data", take);
  child.stdin.on("error", () => {});
  const kill = () => child.kill();
  stop?.addEventListener("abort", kill, { once: true });
  const timer = timeout ? setTimeout(() => { late = true; kill(); }, timeout) : undefined;
  const ended = new Promise<Said>((done) => {
    child.once("error", (e) => done({ code: -1, output: e.message }));
    child.once("close", (code) => done({ code: late ? -2 : code ?? -1, output: output.trim() }));
  });
  const fed = input ? pipeline(input, child.stdin).then(() => undefined, (e: Error) => e) : Promise.resolve(void child.stdin.end());
  return ended.then(async (said) => {
    clearTimeout(timer);
    stop?.removeEventListener("abort", kill);
    input?.destroy();
    const problem = await fed;
    if (stop?.aborted) throw new Cancelled();
    if (problem && !said.code) throw problem;
    return said;
  });
}

const words = (output: string) => mask(output.trim().split("\n").at(-1) ?? "").slice(0, 200);

// What Docker writes as 1.5GB, 69.3kB or 12MiB, in bytes.
export function sizeOf(text = ""): number | undefined {
  const [, n, unit = "", two] = /^\s*([\d.]+)\s*([kKMGTP]?)(i?)B/.exec(text) ?? [], power = " KMGTP".indexOf(unit.toUpperCase() || " ");
  return n === undefined || !Number.isFinite(Number(n)) ? undefined : Math.round(Number(n) * (two ? 1024 : 1000) ** power);
}
// All that Docker keeps on the disk, as one number: whose it is does not matter here, and is not told.
async function usedBy(): Promise<number | undefined> {
  const { code, output } = await run(["system", "df", "--format", "{{.Type}}|{{.Size}}"], { timeout: 8000 });
  const sizes = output.split(/\r?\n/).flatMap((line) => sizeOf(line.split("|")[1]) ?? []);
  return code === 0 && sizes.length ? sizes.reduce((n, one) => n + one, 0) : undefined;
}

type Found = DockLook & { arch?: string };
export async function lookDocker(): Promise<Found> {
  const elsewhere = await borrowDocker();
  const { code, output } = await run(["version", "--format", "{{.Server.Version}}|{{.Server.Os}}|{{.Server.Arch}}"], { timeout: 30_000 });
  if (code === 0) {
    const [engine, system, arch] = output.split("\n").at(-1)!.trim().split("|");
    return system === "linux" ? { state: "ok", arch, ...(/^[\w.+-]{1,40}$/.test(engine) && { engine }) } : { state: "bad", why: "도커를 리눅스 컨테이너로 바꿔야 함" };
  }
  if (code === -2) return { state: "bad", why: "도커가 응답하지 않음" };
  if (/permission denied|access is denied/i.test(output)) return { state: "bad", why: "도커를 쓸 권한이 없음" };
  const why = reason(output);
  if (why === "이 PC에 도커가 없음" || /ENOENT/.test(output)) return elsewhere ? { state: "bad", why: "다른 사용자 계정에만 설치된 도커라 쓸 수 없음" } : { state: "none" };
  if (!why || /켜져 있지 않거나/.test(why)) return { state: "off" };
  return { state: "bad", why };
}
const needs = (found: Found) => { if (found.state !== "ok") throw new Undone(found.state === "off" ? "도커가 꺼져 있어 못 함" : dockWhy(found)); };
const gone = (output: string) => /docker (api|daemon)|error during connect|ENOENT/i.test(output);

const has = async (image: string) => (await run(["image", "inspect", "-f", "{{.Id}}", image], { timeout: 30_000 })).code === 0;
// How much there is to download, as the page of the image tells. `docker manifest inspect` asks for every platform in turn:
// that takes up to 24 s, and each answer counts toward what one address may download from Docker Hub. This one does not count.
const weights = new Map<string, number>();
async function weigh(image: string, arch = "amd64"): Promise<number | undefined> {
  const key = `${image} ${arch}`, [name, tag] = image.split(":");
  if (weights.has(key)) return weights.get(key);
  try {
    const answer = await fetch(`https://hub.docker.com/v2/repositories/${name.includes("/") ? name : `library/${name}`}/tags/${tag}`, { signal: AbortSignal.timeout(5000) });
    const { images } = await answer.json() as { images?: { architecture?: string; os?: string; size?: number }[] };
    const size = images?.find((one) => one.os === "linux" && one.architecture === arch)?.size;
    if (size) weights.set(key, size);
    return size || undefined;
  } catch { return undefined; }
}

const recipe = ({ type, version }: Pick<Spec, "type" | "version">): Recipe => {
  if (!isBoxed(type)) throw new Undone("도커 복원이 없는 종류");
  const its = RECIPES[type];
  if (!its.versions.test(version)) throw new Undone("프로그램 버전을 알 수 없음");
  return its;
};

// What it is like here, before anything is begun. Nothing is changed. more: also what takes a while to find out and is only shown.
export async function lookFor(type: Boxed, version?: string, more = false): Promise<DockLook> {
  const { arch, ...found } = await lookDocker();
  if (found.state !== "ok" || !version) return found;
  const { image, extra } = recipe({ type, version }), name = image(version);
  const [[there, size], used] = await Promise.all([has(name).then(async (there) => [there, there ? 0 : await weigh(name, arch)] as const), more ? usedBy() : undefined]);
  return { ...found, version, image: name, there, ...(used !== undefined && { used }), ...(size !== undefined && { pull: size + extra }) };
}

const KIND = "backup-dashboard.kind";
// Once it is there to stay, it goes on for as long as it is switched on.
const LASTS = `sleep "$1"; [ -e /bd/kept ] && exec sleep 2147483647`;
const SEEN = 2000; // ms that one answer about a container is good for
const live = new Set<Box>();
export class Box {
  private readonly nth = randomBytes(6).toString("hex");
  name = `backup-dashboard-drill-${this.nth}`;
  private stays = false;
  private image = "";
  private id = "";
  private free?: number;
  private began?: string;
  private arch = "";
  private readonly recipe: Recipe;
  readonly spec: Spec;
  constructor(spec: Spec) { this.spec = spec; this.recipe = recipe(spec); }

  // The program, in the version of the backup, and the room there is for it.
  async install() {
    const found = await lookDocker();
    needs(found);
    this.arch = found.arch!;
    live.add(this);
    await fs.mkdir(dataDir, { recursive: true });
    await fs.writeFile(mark, "");
    await sweepBoxes();
    const { keep, card } = this.spec;
    const wanted = this.recipe.image(this.spec.version);
    if (await has(wanted)) this.image = wanted;
    else await this.pull(wanted);
    if (keep && card) for (const name of await keptBoxes(card)) await run(["rm", "-f", "-v", name], { timeout: 300_000 }); // the one before makes room, once the program is there
    const env = Object.entries(this.recipe.env ?? {}).flatMap(([name, value]) => ["-e", `${name}=${value}`]);
    // It ends by itself after the longest a drill may take, also when this program is never started again.
    const said = await run(["run", "-d", ...(keep ? [] : ["--rm"]), "--init", "--pull", "never", "--name", this.name, "--label", LABEL, ...(card ? ["--label", cardLabel(card)] : []), "--network", "none", "--security-opt", "no-new-privileges", ...env, "--label", `${KIND}=${this.spec.type}`, "--entrypoint", keep ? "sh" : "sleep", this.image, ...(keep ? ["-c", LASTS, "sh"] : []), String(Math.ceil(this.spec.hours + 1) * 3600)]);
    if (said.code !== 0) throw new Undone(`도커에서 컨테이너를 켜지 못함. ${words(said.output)}`.trim());
    this.id = lines(said.output).findLast((line) => /^[0-9a-f]{64}$/.test(line))?.slice(0, 12) ?? "";
    this.began = new Date().toISOString();
    const free = Number((await this.sh("df -Pk / | tail -1")).trim().split(/\s+/)[3]) * 1024;
    if (Number.isFinite(free)) this.free = free;
    if (free < this.recipe.room(this.spec.size) * (1 + FIXED.spare)) throw new Undone("도커의 빈 용량이 모자람");
    await this.recipe.prepare?.(this, this.arch);
  }

  private async pull(image: string) {
    const total = await weigh(image, this.arch);
    const layers = new Set<string>(), ready = new Set<string>();
    log(`restore drill: downloading ${image}`);
    const { code, output } = await run(["pull", image], { line: (text) => {
      const [, layer, what] = /^([0-9a-f]{12}): (.+)$/.exec(text.trim()) ?? [];
      if (!layer) return;
      layers.add(layer);
      if (/^(Pull complete|Already exists)/.test(what)) ready.add(layer);
      const share = ready.size / layers.size;
      count(total ? Math.round(total * share) : ready.size, total, "bytes", { share: share * 0.9 });
    } });
    if (code !== 0) throw new Undone(/manifest unknown|not found|no matching manifest/i.test(output) ? `도커 허브에 없는 버전: ${image}` : /too ?many ?requests|rate limit|: 429\b/i.test(output) ? "도커 허브의 내려받기 한도를 넘음. 몇 시간 뒤에 다시 가능" : gone(output) ? "도커가 꺼져 있어 못 함" : `프로그램을 내려받지 못함. ${words(output)}`.trim());
    // Under a name of ours from here on. What the others call theirs was not there before.
    this.image = `${IMAGES}/${path.posix.basename(image)}`;
    if ((await run(["tag", image, this.image])).code !== 0) throw new Undone("프로그램을 내려받지 못함");
    await run(["rmi", image]);
  }

  async put(tar: Readable) {
    const { code, output } = await run(["cp", "-", `${this.name}:/`], { input: tar });
    if (code !== 0) throw new Undone(/no space left/i.test(output) ? "도커의 빈 용량이 모자람" : `도커에 백업을 넣지 못함. ${words(output)}`.trim());
  }
  putItems(items: Item[]) { return this.put(Readable.from(tarOf(items), { objectMode: false })); }

  // A script inside. What it is given comes as words of its own, never as a part of the script.
  async ask(script: string, given: string[] = [], { line, back }: { line?: (text: string) => void; back?: true } = {}): Promise<Said> {
    const said = await run(["exec", ...(back ? ["-d"] : []), this.name, "sh", "-c", script, "sh", ...given], { line });
    if (said.code && (gone(said.output) || /No such container|is not running/i.test(said.output))) throw new Undone(/No such container|is not running/i.test(said.output) ? "테스트하는 동안 컨테이너가 꺼짐" : "도커가 꺼져 있어 못 함");
    return said;
  }
  async sh(script: string, given: string[] = []) {
    const { code, output } = await this.ask(script, given);
    if (code !== 0) throw new Error(words(output) || "처리 실패");
    return output;
  }
  boot() { return this.recipe.boot(this); }
  look(): Promise<DockFacts> { return this.recipe.look(this); }

  // What was made for it. None as long as there is no container.
  get kept(): BoxKept | undefined { return this.id ? { name: this.name, id: this.id, image: this.recipe.image(this.spec.version), ...(this.stays && { stays: true as const }) } : undefined; }
  // How its container is doing. Only this one is ever asked for. Whoever asks at the same time gets the same answer.
  private seen?: { at: number; its: Promise<BoxSeen | undefined> };
  see(): Promise<BoxSeen | undefined> {
    if (!this.kept) return Promise.resolve(undefined); // not made yet
    if (!this.seen || Date.now() - this.seen.at > SEEN) this.seen = { at: Date.now(), its: always(() => this.lookAtIt()).catch(() => undefined) };
    return this.seen.its;
  }
  private async lookAtIt(): Promise<BoxSeen | undefined> {
    const kept = this.id && { name: this.name, id: this.id, image: this.recipe.image(this.spec.version) };
    if (!kept || !live.has(this)) return;
    const [is, takes] = await Promise.all([
      run(["inspect", "--type", "container", "-f", "{{.State.Status}}", this.name], { timeout: 10_000 }),
      run(["stats", "--no-stream", "--format", "{{.CPUPerc}}|{{.MemUsage}}", this.name], { timeout: 10_000 }),
    ]);
    if (is.code !== 0) return;
    const [cpu, memory = ""] = takes.code === 0 ? lines(takes.output).at(-1)?.split("|") ?? [] : [], percent = parseFloat(cpu ?? ""), [now, most] = memory.split("/").map(sizeOf);
    return { ...kept, state: lines(is.output).at(-1) ?? "", began: this.began, ...(Number.isFinite(percent) && { cpu: percent }), ...(now !== undefined && { memory: now }), ...(most && { most }), ...(this.free !== undefined && { free: this.free }) };
  }

  // keep: it is only switched off and gets another name, by which it is known that it has to stay. It has no network and no open port then either.
  close(keep = false) {
    return always(async () => {
      if (!live.has(this)) return; // it never came to be
      if (keep && this.spec.keep && this.id) {
        const name = `${KEPT}${this.nth}`;
        // What cannot be laid out for people stays all the same, and says why when it is to be switched on.
        await this.sh("mkdir -p /bd && echo yes > /bd/kept").then(() => this.recipe.settle?.(this)).catch((e: Error) => { console.error("kept container cannot be switched on later", mask(e.message)); return this.ask(`rm -f ${SERVE}`).catch(() => {}); });
        await run(["stop", "-t", "10", this.name], { timeout: 120_000 });
        if ((await run(["rename", this.name, name], { timeout: 60_000 })).code === 0) { this.name = name; this.stays = true; }
      }
      live.delete(this);
      if (!await sweepBoxes()) throw new Error("도커에 지우지 못한 것이 있음");
    });
  }
}

// Those that were left on purpose. card: only of that one.
const KEPT = "backup-dashboard-kept-", keptName = new RegExp(`^${KEPT}[0-9a-f]{12}$`);
const cardLabel = (card: string) => `backup-dashboard.card=${createHash("sha256").update(card).digest("hex").slice(0, 16)}`;
async function keptBoxes(card?: string) {
  const { code, output } = await run(["ps", "-a", "--filter", `label=${LABEL}`, ...(card ? ["--filter", `label=${cardLabel(card)}`] : []), "--format", "{{.Names}}"], { timeout: 60_000 });
  if (code !== 0) throw new Undone(gone(output) ? DOCKER_OFF : "도커를 쓸 수 없음");
  return lines(output).filter((name) => keptName.test(name));
}
// One that was left, for drill-live.ts. Only what bears the label and such a name is ever touched.
const mine = async (name: string) => { if (!keptName.test(name) || !(await keptBoxes()).includes(name)) throw new Undone("남긴 컨테이너가 없음"); };
export async function stateOf(name: string): Promise<string> {
  if (!keptName.test(name)) return "";
  const { code, output } = await run(["ps", "-a", "--filter", `label=${LABEL}`, "--filter", `name=^${name}$`, "--format", "{{.State}}"], { timeout: 30_000 });
  if (code !== 0) throw new Undone(dockWhy(await lookDocker()) || "도커를 쓸 수 없음");
  return lines(output).at(-1) ?? "";
}
export async function kindOf(name: string): Promise<Boxed | undefined> {
  needs(await lookDocker());
  await mine(name);
  const kind = lines((await run(["inspect", "--type", "container", "-f", `{{index .Config.Labels "${KIND}"}}`, name], { timeout: 30_000 })).output).at(-1);
  return isBoxed(kind) ? kind : undefined;
}
export async function startBox(name: string) {
  const { code, output } = await run(["start", name], { timeout: 60_000 });
  if (code !== 0) throw new Undone(`도커에서 컨테이너를 켜지 못함. ${words(output)}`.trim());
}
// It can be on for days beside the real one. Not every Docker can hold it to that, which is no reason not to start it.
export async function limitBox(name: string) {
  const cores = Number(await sayIn(name, "nproc").catch(() => "")) || 1;
  await run(["update", "--cpus", String(Math.min(2, cores)), "--memory", "4g", "--memory-swap", "4g", name], { timeout: 30_000 });
}
export async function stopBox(name: string) {
  if (await stateOf(name) !== "running") return;
  await sayIn(name, 'if [ -e /bd/pid ]; then kill "$(cat /bd/pid)" 2> /dev/null; for n in $(seq 60); do kill -0 "$(cat /bd/pid)" 2> /dev/null || break; sleep 0.5; done; rm -f /bd/pid; fi; true').catch(() => {});
  const { code } = await run(["stop", "-t", "10", name], { timeout: 120_000 });
  if (code !== 0) throw new Error("컨테이너를 끄지 못함");
}
export async function sayIn(name: string, script: string, given: string[] = [], back = false): Promise<string> {
  const { code, output } = await run(["exec", ...(back ? ["-d"] : []), name, "sh", "-c", script, "sh", ...given], { timeout: 60_000 });
  if (code && (gone(output) || /No such container|is not running/i.test(output))) throw new Undone(gone(output) ? DOCKER_OFF : "컨테이너가 꺼짐");
  if (code) throw new Error("처리 실패");
  return output.trim();
}
// Somebody wants one gone. Only what this dashboard made and left is ever taken away; one that is gone already is fine.
export const dropBox = (name: string) => always(async () => {
  needs(await lookDocker());
  if (!(await keptBoxes()).includes(name)) return;
  const { code, output } = await run(["rm", "-f", "-v", name], { timeout: 300_000 });
  if (code !== 0 && !/no such container/i.test(output)) throw new Error("지우지 못한 컨테이너가 있음");
  await sweepBoxes();
});

const lines = (output: string) => output.split(/\r?\n/).map((one) => one.trim()).filter(Boolean);
// Takes away all of ours that no drill uses now. False: it could not, and is tried again.
let later: NodeJS.Timeout | undefined;
export const sweepBoxes = (): Promise<boolean> => always(async () => {
  const used = new Set([...live].map(({ name }) => name));
  const all = await run(["ps", "-a", "--filter", `label=${LABEL}`, "--format", "{{.Names}}"], { timeout: 60_000 });
  let good = all.code === 0;
  for (const name of good ? lines(all.output) : []) if (!used.has(name) && !keptName.test(name)) {
    const { code, output } = await run(["rm", "-f", "-v", name], { timeout: 300_000 }); // with the volumes that only it had
    if (code !== 0 && !/no such container/i.test(output)) good = await stopping(name) && good;
  }
  if (good && !live.size) {
    const images = await run(["images", "--filter", `reference=${IMAGES}/*`, "--format", "{{.Repository}}:{{.Tag}}"], { timeout: 60_000 });
    const held = await run(["ps", "-a", "--filter", `label=${LABEL}`, "--format", "{{.Image}}"], { timeout: 60_000 }), needed = new Set(lines(held.output)); // what stays needs its image
    good &&= held.code === 0;
    for (const image of good && images.code === 0 ? lines(images.output) : []) if (image.startsWith(`${IMAGES}/`) && !needed.has(image)) good = (await run(["rmi", image], { timeout: 300_000 })).code === 0 && good;
    good &&= images.code === 0;
    if (good) await fs.rm(mark, { force: true });
  }
  if (!good) {
    clearTimeout(later);
    later = setTimeout(() => void sweepBoxes().catch(console.error), 10 * 60 * 1000);
    later.unref();
  }
  return good;
});
// One that goes away by itself just now is not there a moment later.
async function stopping(name: string) {
  for (let n = 0; n < 20; n++) {
    if (!lines((await run(["ps", "-a", "--filter", `name=^${name}$`, "--format", "{{.Names}}"], { timeout: 60_000 })).output).includes(name)) return true;
    await new Promise((done) => setTimeout(done, 500));
  }
  return false;
}
// After the program was cut off. Docker is not even asked when there was nothing.
export async function tidyBoxes() {
  if (await fs.stat(mark).then(() => true, () => false)) await sweepBoxes();
}
export { DOCKER_OFF, NO_DOCKER };
