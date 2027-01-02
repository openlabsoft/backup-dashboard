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
import { dockSettings, imagesOf, noteImage, ownOf, viewOf } from "./dock-settings";
import { type BoxKept, type BoxSeen, type DockFacts, type DockLook, DOCKER_OFF, OUR_BOX, autoName, badName, type Boxed, dockWhy, isBoxed, NO_DOCKER } from "./drill-kinds";
import { type Recipe, RECIPES, SERVE } from "./drill-recipes";
import { hostRoom, needIn, tooFull } from "./drill-room";
import { type Item, tarOf } from "./drill-tar";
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

// Where Docker keeps everything, when that is on this computer and not in one that Docker Desktop plays.
async function rootOf() {
  const { code, output } = await run(["info", "--format", "{{.OperatingSystem}}|{{.DockerRootDir}}"], { timeout: 8000 });
  const [system, root = ""] = output.split("\n").at(-1)!.trim().split("|");
  return code === 0 && !/desktop/i.test(system) && path.isAbsolute(root) ? root : undefined;
}
const roomHere = (used?: number) => hostRoom({ root: rootOf, used: async () => used ?? usedBy() }).catch((e) => { if (e instanceof Cancelled) throw e; return undefined; });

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
// What a program is called once it was downloaded for a test. Where more than an image is needed, whole: with all of it in there.
const oursOf = (image: string) => `${IMAGES}/${path.posix.basename(image)}`, wholeOf = ({ type, version }: Pick<Spec, "type" | "version">) => `${IMAGES}/${type}:${version}`;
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
  const whole = !!extra && await has(wholeOf({ type, version }));
  const [[there, size], used, free] = await Promise.all([(async () => whole || await has(name) || await has(oursOf(name)))().then(async (there) => [there, there ? 0 : await weigh(name, arch)] as const), more ? usedBy() : undefined, roomHere()]);
  return { ...found, version, image: name, there, ...(used !== undefined && { used }), ...(free !== undefined && { free }), ...(size !== undefined && { pull: size + (whole ? 0 : extra) }) };
}

const DRILL = `${OUR_BOX}drill-`, isDrill = (name: string) => new RegExp(`^${DRILL}[0-9a-f]{12}$`).test(name);
const KIND = "backup-dashboard.kind";
// Once it is there to stay, it goes on for as long as it is switched on.
const LASTS = `sleep "$1"; [ -e /bd/kept ] && exec sleep 2147483647`;
const SEEN = 2000; // ms that one answer about a container is good for
const live = new Set<Box>();
export class Box {
  private readonly nth = randomBytes(6).toString("hex");
  name = `${DRILL}${this.nth}`;
  private called?: string; // what somebody wants it to be called once it stays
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
    if (keep && card) {
      const called = ownOf(await dockSettings(), cardMark(card)).name;
      if (called && await nameHeld(called, card)) throw new Undone(`이미 있는 컨테이너 이름: ${called}`);
      this.called = called;
    }
    const whole = this.recipe.extra ? wholeOf(this.spec) : "", ready = !!whole && await has(whole);
    const here = ready ? whole : await has(wanted) ? wanted : await has(oursOf(wanted)) ? oursOf(wanted) : "";
    const room = this.recipe.room(this.spec.size), first = await roomHere(), all = needIn(room, ready ? 0 : (here ? 0 : ((await weigh(wanted, this.arch)) ?? 0)) + this.recipe.extra);
    if (first !== undefined && first < all) throw new Undone(tooFull(all, first)); // before anything is downloaded
    if (here) this.image = here;
    else await this.pull(wanted);
    if (keep && card) for (const name of await keptBoxes(card)) await run(["rm", "-f", "-v", name], { timeout: 300_000 }); // the one before makes room, once the program is there
    const env = Object.entries(this.recipe.env ?? {}).flatMap(([name, value]) => ["-e", `${name}=${value}`]);
    // It ends by itself after the longest a drill may take, also when this program is never started again.
    const said = await run(["run", "-d", ...(keep ? [] : ["--rm"]), "--init", "--pull", "never", "--name", this.name, "--label", LABEL, ...(card ? ["--label", cardLabel(card)] : []), "--network", "none", "--security-opt", "no-new-privileges", ...env, "--label", `${KIND}=${this.spec.type}`, "--entrypoint", keep ? "sh" : "sleep", this.image, ...(keep ? ["-c", LASTS, "sh"] : []), String(Math.ceil(this.spec.hours + 1) * 3600)]);
    if (said.code !== 0) throw new Undone(`도커에서 컨테이너를 켜지 못함. ${words(said.output)}`.trim());
    this.id = lines(said.output).findLast((line) => /^[0-9a-f]{64}$/.test(line))?.slice(0, 12) ?? "";
    this.began = new Date().toISOString();
    // What Docker itself sees, and what the drive below it has: the smaller one counts.
    const [, , used, inside] = (await this.sh("df -Pk / | tail -1")).trim().split(/\s+/).map((n) => Number(n) * 1024), below = Number.isFinite(inside) ? await roomHere(used) : undefined;
    const free = Math.min(inside, below ?? Infinity), need = needIn(room);
    if (Number.isFinite(free)) this.free = free;
    if (free < need) throw new Undone(tooFull(need, free));
    if (!ready) await this.recipe.prepare?.(this, this.arch);
    if (!card) return;
    // Left for the next test of this card, in place of what it left before. What somebody had here already is theirs, and is never written down.
    const stays = ownOf(await dockSettings(), cardMark(card)).image !== false;
    if (stays && whole && !ready && (await run(["commit", this.name, whole], { timeout: 300_000 })).code === 0) await noteImage(cardMark(card), whole);
    else await noteImage(cardMark(card), stays && this.image.startsWith(`${IMAGES}/`) ? this.image : undefined);
  }

  private async pull(image: string) {
    const total = await weigh(image, this.arch);
    const before = await run(["images", "-a", "-q", "--no-trunc"], { timeout: 60_000 }), layers = new Set<string>(), ready = new Set<string>();
    if (before.code !== 0) throw new Undone("도커에 있는 이미지를 알아내지 못함");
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
    // The same image was here already without this name: it is somebody's, so it gets no name of ours and is never deleted.
    const got = await run(["image", "inspect", "-f", "{{.Id}}", image], { timeout: 30_000 }), id = lines(got.output).find((line) => /^sha256:[0-9a-f]{64}$/.test(line));
    if (got.code !== 0 || !id || lines(before.output).includes(id)) { this.image = image; return; }
    // Under a name of ours from here on. What the others call theirs was not there before.
    this.image = oursOf(image);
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
        // What cannot be laid out for people stays all the same, and says why when it is to be switched on.
        await this.sh("mkdir -p /bd && echo yes > /bd/kept").then(() => this.recipe.settle?.(this)).catch((e: Error) => { console.error("kept container cannot be switched on later", mask(e.message)); return this.ask(`rm -f ${SERVE}`).catch(() => {}); });
        await run(["stop", "-t", "10", this.name], { timeout: 120_000 });
        // Somebody else may have taken that name meanwhile.
        const become = async (name: string) => { const { code, output } = await run(["rename", this.name, name], { timeout: 60_000 }); if (code === 0) { this.name = name; this.stays = true; } return code === 0 || !/already in use|conflict/i.test(output); };
        if (!this.called || !await become(this.called)) for (let n = 1; n < 1000 && !await become(autoName(n)); n++);
      }
      live.delete(this);
      if (!await sweepBoxes()) throw new Error("도커에 지우지 못한 것이 있음");
    });
  }
}

// Those that were left on purpose. card: only of that one.
// It is the label that says whether one is ours. Of ours each has the name of a test as long as that runs, so whatever is called otherwise stays.
const KEPT = `${OUR_BOX}kept-`, mayStay = (name: string) => !isDrill(name) && (new RegExp(`^${KEPT}[0-9a-f]{12}$`).test(name) || !badName(name));
const CARD = "backup-dashboard.card";
export const cardMark = (card: string) => createHash("sha256").update(card).digest("hex").slice(0, 16);
const cardLabel = (card: string) => `${CARD}=${cardMark(card)}`;
async function keptBoxes(card?: string) {
  const { code, output } = await run(["ps", "-a", "--filter", `label=${LABEL}`, ...(card ? ["--filter", `label=${cardLabel(card)}`] : []), "--format", "{{.Names}}"], { timeout: 60_000 });
  if (code !== 0) throw new Undone(gone(output) ? DOCKER_OFF : "도커를 쓸 수 없음");
  return lines(output).filter(mayStay);
}
// Another container than the one this card left has that name: the next one could not get it.
export async function nameHeld(name: string, card: string): Promise<boolean> {
  const { code, output } = await run(["inspect", "--type", "container", "-f", "{{.Name}}", name], { timeout: 30_000 });
  return code === 0 && lines(output).at(-1)?.replace(/^\//, "") === name && !(await keptBoxes(card)).includes(name);
}
// What the next container of that card is called by itself: the one it left before makes room.
export async function nextName(card: string): Promise<string> {
  const { code, output } = await run(["ps", "-a", "--format", "{{.Names}}"], { timeout: 30_000 });
  if (code !== 0) throw new Undone("도커를 쓸 수 없음");
  const own = await keptBoxes(card), others = new Set(lines(output).flatMap((line) => line.split(",")).filter((name) => !own.includes(name)));
  for (let n = 1; ; n++) if (!others.has(autoName(n))) return autoName(n);
}
// One that was left, for drill-live.ts. Only what bears the label is ever touched.
const mine = async (name: string) => { if (!mayStay(name) || !(await keptBoxes()).includes(name)) throw new Undone("남긴 컨테이너가 없음"); };
export async function stateOf(name: string): Promise<string> {
  if (!mayStay(name)) return "";
  const { code, output } = await run(["ps", "-a", "--filter", `label=${LABEL}`, "--filter", `name=^${name.replaceAll(".", "\\.")}$`, "--format", "{{.State}}"], { timeout: 30_000 });
  if (code !== 0) throw new Undone(dockWhy(await lookDocker()) || "도커를 쓸 수 없음");
  return lines(output).at(-1) ?? "";
}
export async function kindOf(name: string): Promise<Boxed | undefined> {
  needs(await lookDocker());
  await mine(name);
  const kind = lines((await run(["inspect", "--type", "container", "-f", `{{index .Config.Labels "${KIND}"}}`, name], { timeout: 30_000 })).output).at(-1);
  return isBoxed(kind) ? kind : undefined;
}
export const cardIn = async (name: string) => lines((await run(["inspect", "--type", "container", "-f", `{{index .Config.Labels "${CARD}"}}`, name], { timeout: 30_000 })).output).at(-1) ?? "";
// What this Docker has in all, which on Windows and a Mac is less than the PC has.
export async function mostHere(): Promise<{ memory: number; cpus: number } | undefined> {
  const { code, output } = await run(["info", "--format", "{{.NCPU}}|{{.MemTotal}}"], { timeout: 30_000 }), [cpus, memory] = (lines(output).at(-1) ?? "").split("|").map(Number);
  return code === 0 && cpus > 0 && memory > 0 ? { cpus, memory: Math.max(1, Math.floor(memory / 1024 ** 3 + 0.1)) } : undefined; // a PC of 4 GB tells a little less
}
// How much that takes which a card left for its next test.
export async function savedFor(card: string): Promise<number | undefined> {
  const [image] = imagesOf(await dockSettings(), card);
  if (!image) return undefined;
  const { code, output } = await run(["images", "--filter", `reference=${image}`, "--format", "{{.Size}}"], { timeout: 30_000 });
  return code === 0 ? sizeOf(lines(output).at(-1)) : undefined;
}
export async function startBox(name: string) {
  const { code, output } = await run(["start", name], { timeout: 60_000 });
  if (code !== 0) throw new Undone(`도커에서 컨테이너를 켜지 못함. ${words(output)}`.trim());
}
// It can be on for days beside the real one. Not every Docker can hold it to that, which is no reason not to start it.
export async function limitBox(name: string) {
  const { memory, cpus } = viewOf(await dockSettings(), await cardIn(name), await mostHere());
  await run(["update", "--cpus", String(cpus), "--memory", `${memory}g`, "--memory-swap", `${memory}g`, name], { timeout: 30_000 });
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
  for (const name of good ? lines(all.output) : []) if (!used.has(name) && isDrill(name)) {
    const { code, output } = await run(["rm", "-f", "-v", name], { timeout: 300_000 }); // with the volumes that only it had
    if (code !== 0 && !/no such container/i.test(output)) good = await stopping(name) && good;
  }
  if (good && !live.size) {
    const images = await run(["images", "--filter", `reference=${IMAGES}/*`, "--format", "{{.Repository}}:{{.Tag}}"], { timeout: 60_000 });
    const held = await run(["ps", "-a", "--filter", `label=${LABEL}`, "--format", "{{.Image}}"], { timeout: 60_000 }), needed = new Set([...lines(held.output), ...imagesOf(await dockSettings())]); // what stays needs its image, and the next test its program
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
