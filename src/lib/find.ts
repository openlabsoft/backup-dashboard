import { PAGE } from "./pages";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { exec } from "./exec";
import { folderName } from "./folder-name";
import { exe, system, windows } from "./platform";
import { findRepos } from "./svn";
import { said } from "./call";
import { type Held, isHeld } from "./held";
import { wrong } from "./remote";
import type { Found, Job, JobType } from "./types";
import { heldFields } from "./validate";
import { TAKEN } from "./free-name";

// Looks for the servers that are installed on this PC, so that their settings need not be typed. Only looks; whatever is not sure is left out.
type Service = { name: string; line: string; dir?: string; env: Record<string, string> };
// Redis is not the "Redist" of a program that comes with others, such as GameInputRedistService.
const WANTED: Partial<Record<JobType, RegExp>> = { perforce: /p4d|p4s|perforce/i, gitea: /gitea/i, svn: /svnserve|visualsvn/i,
  jenkins: /jenkins/i, teamcity: /^teamcity(?!.*agent)/i, oracle: /^OracleService|oracle.*(db|rdbms)|^oracle/i, postgres: /postgres/i, mssql: /^MSSQL(\$|SERVER)|sqlservr|mssql-server/i, mongodb: /mongod(b|\b)/i, mysql: /mysql/i, mariadb: /maria/i,
  redis: /redis(?!t([rs]|[^a-z]|$))|memurai|valkey/i, elasticsearch: /elasticsearch/i, cassandra: /cassandra/i };
// The same for the image of a container.
const IMAGES: Partial<Record<JobType, RegExp>> = { gitea: /(^|\/)gitea(\/gitea)?(:|@|$)/i, forgejo: /forgejo(?!.*runner)/i, gitlab: /gitlab\/gitlab-|gitlab-(ce|ee)/i, teamcity: /teamcity-server/i, jenkins: /jenkins\/jenkins|(^|\/)jenkins(:|@|$)/i,
  oracle: /oracle.*(free|xe|database|enterprise)/i, postgres: /postg(res|is)|timescale|pgvector/i, mssql: /mssql|azure-sql-edge/i, mongodb: /(^|\/)mongo(db)?(-.*)?(:|@|$)/i, mysql: /(^|\/)(mysql|percona)(-server)?(:|@|$)/i, mariadb: /mariadb/i,
  redis: /(^|\/)(redis|valkey|redis-stack.*)(:|@|$)/i, elasticsearch: /(^|\/)elasticsearch(:|@|$)/i, cassandra: /cassandra/i };

const there = (p: string | undefined) => (p && existsSync(p) ? p : undefined);
const ask = (file: string, args: string[]) => exec(file, args, { timeout: 20000 }).then((r) => (r.code === 0 ? r.output : ""));
// "C:\a b\x.exe" web -c "y" as separate words.
const words = (line: string) => [...line.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]);
function option(all: string[], ...names: string[]) {
  for (const [i, word] of all.entries()) {
    if (names.includes(word)) return all[i + 1];
    const name = names.find((one) => one.startsWith("--") && word.startsWith(`${one}=`));
    if (name) return word.slice(name.length + 1);
  }
}

async function registry(key: string) {
  const values: Record<string, string> = {};
  for (const [, name, value] of (await ask("reg.exe", ["query", key])).matchAll(/^ {4}(\S.*?) {4}REG_\w+ {4}(.*?)\r?$/gm)) values[name] = value;
  return values;
}

async function windowsServices(wanted: RegExp): Promise<Service[]> {
  const root = "HKLM\\SYSTEM\\CurrentControlSet\\Services";
  const all: Service[] = [];
  let name = "";
  for (const line of (await ask("reg.exe", ["query", root, "/s", "/v", "ImagePath"])).split(/\r?\n/)) {
    if (/^HKEY_/.test(line)) name = line.split("\\").at(-1)!;
    const image = /ImagePath\s+REG_\w+\s+(.*)$/.exec(line)?.[1];
    if (!image || !(wanted.test(image) || wanted.test(name)) || /\\drivers\\/i.test(image)) continue;
    const env = await registry(`${root}\\${name}\\Parameters`);
    // NSSM keeps the real program beside itself.
    all.push({ name, env, line: env.Application ? `"${env.Application}" ${env.AppParameters ?? ""}` : image, dir: env.AppDirectory });
  }
  return all;
}

async function linuxServices(wanted: RegExp): Promise<Service[]> {
  const names = (await ask("systemctl", ["list-unit-files", "--type=service", "--no-legend", "--no-pager"])).split("\n").map((l) => l.trim().split(/\s+/)[0].replace(/\.service$/, "")).filter((n) => wanted.test(n) && !n.endsWith("@"));
  return Promise.all(names.map(async (name) => {
    const said = await ask("systemctl", ["show", "-p", "ExecStart", "-p", "WorkingDirectory", "-p", "Environment", "--", name]);
    const of = (key: string) => new RegExp(`^${key}=(.*)$`, "m").exec(said)?.[1] ?? "";
    return { name, line: /argv\[\]=(.*?) ;/.exec(of("ExecStart"))?.[1] ?? "", dir: of("WorkingDirectory"), env: Object.fromEntries(words(of("Environment")).map((w) => [w.split("=")[0], w.slice(w.indexOf("=") + 1)])) };
  }));
}

async function macServices(wanted: RegExp): Promise<Service[]> {
  const all: Service[] = [];
  for (const folder of ["/Library/LaunchDaemons", path.join(os.homedir(), "Library/LaunchAgents")]) {
    for (const file of await fs.readdir(folder).catch(() => [])) {
      if (!file.endsWith(".plist") || !wanted.test(file)) continue;
      try {
        const p = JSON.parse(await ask("plutil", ["-convert", "json", "-o", "-", path.join(folder, file)])) as { ProgramArguments?: string[]; Program?: string; WorkingDirectory?: string; EnvironmentVariables?: Record<string, string> };
        all.push({ name: file.replace(/\.plist$/, ""), line: (p.ProgramArguments ?? [p.Program ?? ""]).map((w) => `"${w}"`).join(" "), dir: p.WorkingDirectory, env: p.EnvironmentVariables ?? {} });
      } catch { /* written in another way */ }
    }
  }
  return all;
}

const services = (wanted: RegExp) => (windows ? windowsServices(wanted) : system === "mac" ? macServices(wanted) : linuxServices(wanted));

// Every service of this PC, to choose one; those that look like the wanted server come first.
export async function allServices(type: JobType): Promise<{ value: string; text: string; note?: string; best?: boolean }[]> {
  let all: { value: string; text: string }[];
  if (windows) {
    const said = await ask("powershell.exe", ["-NoProfile", "-Command", "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-Service -ErrorAction SilentlyContinue | ForEach-Object { $_.Name + [char]9 + $_.DisplayName }; exit 0"]);
    all = said.split(/\r?\n/).filter((l) => l.includes("\t")).map((l) => { const [value, text] = l.split("\t"); return { value, text }; });
  } else if (system === "mac") {
    all = (await macServices(/./)).map(({ name }) => ({ value: name, text: name }));
  } else {
    const said = await ask("systemctl", ["list-units", "--type=service", "--all", "--plain", "--no-legend", "--no-pager"]);
    all = [...said.matchAll(/^\s*(\S+)\.service\s+loaded\s+\S+\s+\S+\s+(.*)$/gm)].map(([, value, text]) => ({ value, text }));
  }
  if (!all.length) throw new Error("서비스 목록을 가져오지 못함. 직접 입력 필요");
  const wanted = WANTED[type];
  return all.map((s) => ({ value: s.value, text: s.text || s.value, ...(s.text !== s.value && { note: s.value }), best: !!wanted && (wanted.test(s.value) || wanted.test(s.text)) }))
    .sort((a, b) => Number(b.best) - Number(a.best) || a.text.localeCompare(b.text));
}

// A program by its name: beside what the service runs, where it is usually put, or on the way to all programs.
async function program(name: string, beside: string | undefined, usual: string[]) {
  const file = exe(name);
  const near = [beside && path.join(beside, file), ...usual.map((dir) => path.join(dir, file))].map((p) => there(p || undefined)).find(Boolean);
  return near ?? there((await ask(windows ? "where.exe" : "which", [file])).split(/\r?\n/)[0]?.trim());
}

const PROGRAMS = process.env.ProgramFiles ?? "C:\\Program Files";
const BIN = windows ? [] : ["/usr/local/bin", "/usr/bin", "/opt/homebrew/bin", "/opt/perforce/sbin", "/usr/sbin", "/usr/local/sbin"];

const address = (port: string | undefined) => {
  if (!port) return undefined;
  const parts = port.split(":");
  const last = parts.pop()!;
  return [...parts.filter((p) => /^(ssl|tcp)/i.test(p)).slice(0, 1).filter((p) => /^ssl/i.test(p)), "localhost", last].join(":");
};

async function perforce(): Promise<Found[]> {
  const shared = windows ? await registry("HKLM\\SOFTWARE\\Perforce\\Environment") : {};
  const found: Found[] = [];
  for (const s of await services(WANTED.perforce!)) {
    const all = words(s.line);
    const env = { ...shared, ...s.env };
    const root = there(option(all, "-r") ?? env.P4ROOT);
    if (!root && !windows) continue;
    const p4d = await program("p4d", path.isAbsolute(all[0] ?? "") ? path.dirname(all[0]) : undefined, windows ? [path.join(PROGRAMS, "Perforce", "Server")] : BIN);
    found.push({ title: s.name, values: { service: s.name, source: root, address: address(option(all, "-p") ?? env.P4PORT ?? "1666"), program: p4d } });
  }
  // p4dctl on Linux starts the servers that its own files tell of.
  if (system === "linux") {
    const dir = "/etc/perforce/p4dctl.conf.d";
    for (const file of await fs.readdir(dir).catch(() => [])) {
      const text = await fs.readFile(path.join(dir, file), "utf8").catch(() => "");
      const of = (key: string) => new RegExp(`^\\s*${key}\\s*=\\s*(\\S+)`, "m").exec(text)?.[1];
      const root = there(of("P4ROOT"));
      if (root && !found.some((f) => f.values.source === root)) found.push({ title: file.replace(/\.conf$/, ""), values: { source: root, address: address(of("P4PORT") ?? "1666"), program: await program("p4d", undefined, BIN), service: existsSync("/usr/lib/systemd/system/helix-p4dctl.service") || existsSync("/lib/systemd/system/helix-p4dctl.service") ? "helix-p4dctl" : undefined } });
    }
  }
  return found;
}

async function gitea(): Promise<Found[]> {
  const found: Found[] = [];
  for (const s of await services(WANTED.gitea!)) {
    const all = words(s.line);
    const run = all.find((w) => /gitea/i.test(path.basename(w)) && path.isAbsolute(w));
    const at = option(all, "--work-path", "-w") ?? s.env.GITEA_WORK_DIR;
    const config = there(option(all, "--config", "-c") ?? (at || run ? path.join(at ?? path.dirname(run!), "custom", "conf", "app.ini") : undefined)) ?? (windows ? undefined : there("/etc/gitea/app.ini"));
    const text = config ? await fs.readFile(config, "utf8").catch(() => "") : "";
    const of = (key: string) => new RegExp(`^\\s*${key}\\s*=\\s*(.+?)\\s*$`, "m").exec(text)?.[1];
    // The folder that holds both custom and data.
    const home = [of("WORK_PATH"), at, s.dir, run && path.dirname(run)].find((p) => p && existsSync(path.join(p, "data")));
    found.push({ title: s.name, values: { service: s.name, program: there(run), configFile: config, source: home, healthUrl: text && !/^(fcgi|http\+unix)/.test(of("PROTOCOL") ?? "") ? `${of("PROTOCOL") === "https" ? "https" : "http"}://localhost:${of("HTTP_PORT") ?? "3000"}/api/healthz` : undefined } });
  }
  return found;
}

async function svn(): Promise<Found[]> {
  const visual = windows ? await registry("HKLM\\SOFTWARE\\VisualSVN\\VisualSVN Server") : {};
  const all = await services(WANTED.svn!);
  const usual = windows ? [...(visual.InstallDir ? [path.join(visual.InstallDir, "bin")] : []), path.join(PROGRAMS, "VisualSVN Server", "bin"), path.join(PROGRAMS, "TortoiseSVN", "bin")] : BIN;
  const roots = [visual.RepositoriesRoot, ...all.map((s) => option(words(s.line), "-r", "--root")), ...(windows ? ["C:\\Repositories", "D:\\Repositories"] : ["/srv/svn", "/var/svn", "/var/lib/svn", "/home/svn"])];
  const found: Found[] = [];
  const admin = await program("svnadmin", undefined, usual);
  const service = (all.find((s) => /^visualsvnserver$/i.test(s.name)) ?? all.find((s) => /svnserve/i.test(s.name + s.line)))?.name;
  for (const root of new Set(roots)) {
    if (!there(root) || !(await findRepos(root!).catch(() => null))?.repos.length) continue;
    found.push({ title: root!, values: { source: root, program: admin, service } });
  }
  return found.length || !admin ? found : [{ title: admin, values: { program: admin } }];
}

// All containers of Docker on this PC, or of the one that is reached over SSH.
type Box = { name: string; image: string; on: boolean };
async function boxes(form: Record<string, unknown> = {}): Promise<Box[]> {
  const { via, host, port, keyFile } = heldFields("docker", { ...form, container: "" });
  if (via === "ssh" && !host) throw new Error("SSH 주소 필요");
  const late = new Promise<never>((_, no) => setTimeout(() => no(new Error("도커가 응답하지 않음")), 30_000).unref());
  const { code, output } = await Promise.race([late, said({ type: "docker", via, host, port, keyFile } as Job, ["ps", "-a", "--format", "{{.Names}}\t{{.Image}}\t{{.State}}"], { raw: true })]);
  if (code !== 0) throw wrong("컨테이너 목록을 가져오지 못함.", output);
  return output.split(/\r?\n/).filter((l) => l.includes("\t")).map((l) => { const [name, image, state] = l.split("\t"); return { name, image, on: state === "running" }; });
}
const inDocker = () => boxes().catch(() => []);
export async function containers(form: Record<string, unknown>) {
  const wanted = IMAGES[form.type as JobType];
  return (await boxes(form)).map(({ name, image, on }) => ({ value: name, text: name, note: `${image}${on ? "" : " (꺼짐)"}`, best: !!wanted?.test(image) }))
    .sort((a, b) => Number(b.best) - Number(a.best) || a.text.localeCompare(b.text));
}

// The same on another computer: only containers can be listed there.
export async function findThere(type: JobType, where: { host: string; port?: number; keyFile?: string }): Promise<Found[]> {
  if (!isHeld(type) || type === "sqlite") throw new Error("이 종류는 SSH로 찾을 수 없음");
  const all = await containers({ ...where, via: "ssh", type });
  return all.filter((c) => type === "docker" || c.best).map((c) => ({ title: `${c.text} (${c.note})`, values: { via: "ssh", container: c.value } }));
}

async function held(type: Held): Promise<Found[]> {
  const found: Found[] = [];
  if (type !== "sqlite" && type !== "docker") for (const s of await services(WANTED[type]!)) {
    const [run = ""] = words(s.line), beside = path.isAbsolute(run) ? path.dirname(run) : undefined;
    if (type === "mysql" && /maria/i.test(`${s.name} ${s.line}`)) continue; // calls itself so on some systems
    if (type === "oracle" && windows && !/^OracleService/i.test(s.name)) continue;
    if (type === "teamcity") {
      if (/agent/i.test(`${s.name} ${s.line}`)) continue;
      const bin = beside && existsSync(path.join(beside, windows ? "maintainDB.cmd" : "maintainDB.sh")) ? beside : undefined;
      const said = beside && /^\s*teamcity\.data\.path\s*=\s*(.+?)\s*$/m.exec(await fs.readFile(path.join(beside, "..", "conf", "teamcity-startup.properties"), "utf8").catch(() => ""))?.[1].replace(/\\(.)/g, "$1");
      const home = [s.env.TEAMCITY_DATA_PATH, said || undefined, process.env.TEAMCITY_DATA_PATH, ...(windows ? ["C:\\ProgramData\\JetBrains\\TeamCity"] : []), path.join(os.homedir(), ".BuildServer")].find((p) => p && existsSync(path.join(p, "config", "main-config.xml")));
      found.push({ title: s.name, values: { via: "local", source: home, service: s.name, tools: bin } });
      continue;
    }
    if (type === "jenkins") {
      const own = beside && await fs.readFile(path.join(beside, "jenkins.xml"), "utf8").catch(() => "");
      const said = own && /name="JENKINS_HOME"\s+value="([^"]+)"/i.exec(own)?.[1]?.replace(/%BASE%/gi, beside).replace(/%LocalAppData%/gi, process.env.LOCALAPPDATA ?? "").replace(/%ProgramData%/gi, process.env.ProgramData ?? "");
      const home = [s.env.JENKINS_HOME, said || undefined, ...(windows ? ["C:\\ProgramData\\Jenkins\\.jenkins"] : ["/var/lib/jenkins", path.join(os.homedir(), ".jenkins")])].find((p) => p && existsSync(path.join(p, "config.xml")));
      if (home) found.push({ title: s.name, values: { via: "local", source: home, service: s.name } });
      continue;
    }
    if (type === "elasticsearch" || type === "cassandra" || !beside) { found.push({ title: s.name, values: { via: "local" } }); continue; }
    found.push({ title: s.name, values: { via: "local", instance: /^MSSQL\$(.+)$/i.exec(s.name)?.[1], tools: windows && type !== "mssql" && type !== "mongodb" && type !== "oracle" ? there(beside) : undefined } });
  }
  const wanted = IMAGES[type];
  for (const box of wanted || type === "docker" ? await inDocker() : []) if (type === "docker" || (wanted!.test(box.image) && box.on)) found.push({ title: `${box.name} (${box.image})`, values: { via: "docker", container: box.name } });
  return found;
}

// Which kinds are on this PC, for the list of what can be backed up.
export async function present(): Promise<JobType[]> {
  const all = (await allServices("folder").catch(() => [])).map((s) => s.value);
  const docker = await boxes().catch(() => null);
  const names = (docker ?? []).map((b) => b.image);
  return [...(Object.keys({ ...WANTED, ...IMAGES }) as JobType[]).filter((type) => {
    const own = all.some((n) => WANTED[type]?.test(n) && !(type === "mysql" && /maria/i.test(n)) && !(type === "oracle" && windows && !/^OracleService/i.test(n)));
    return own || names.some((n) => IMAGES[type]?.test(n));
  }), ...(docker ? ["docker" as const] : [])];
}

export async function findServers(type: JobType): Promise<Found[]> {
  if (isHeld(type)) return held(type);
  const found = type === "perforce" ? await perforce() : type === "gitea" ? await gitea() : type === "svn" ? await svn() : [];
  return found.filter((f) => Object.values(f.values).filter(Boolean).length > (type === "svn" ? 0 : 1));
}

// Which of these folders really are in there: a name anywhere below, or a path from the top. Gives up after a few seconds; what was found until then is right.
export async function holds(at: string, wanted: string[]): Promise<string[]> {
  const plain = (s: string) => s.replaceAll("/", "\\").replace(/^\\+|\\+$/g, "").toLowerCase();
  const left = new Map(wanted.slice(0, 80).map((w) => [plain(w), w]));
  const found: string[] = [];
  const end = Date.now() + 3000;
  let level = [""];
  while (level.length && left.size && Date.now() < end) {
    const next: string[] = [];
    for (let i = 0; i < level.length && left.size && Date.now() < end; i += 32) {
      await Promise.all(level.slice(i, i + 32).map(async (dir) => {
        for (const e of await fs.readdir(path.join(at, dir), { withFileTypes: true }).catch(() => [])) {
          if (!e.isDirectory()) continue;
          const below = path.join(dir, e.name);
          const hits = [plain(e.name), plain(below)].filter((k) => left.has(k));
          for (const hit of new Set(hits)) { found.push(left.get(hit)!); left.delete(hit); }
          if (!hits.length) next.push(below);
        }
      }));
    }
    level = next;
  }
  return found;
}

// What is in a folder, to go through the disk step by step. Without a folder: the disks, or where people keep theirs.
// Makes a new folder in one that is open there. Never touches what is there already.
export async function makeFolder(at: string, wanted: unknown): Promise<string> {
  const name = folderName(wanted);
  const made = path.join(at, name);
  await fs.mkdir(made).catch((e: NodeJS.ErrnoException) => {
    throw new Error(e.code === "EEXIST" ? TAKEN : e.code === "ENOENT" ? "폴더가 없음" : ["EACCES", "EPERM", "EROFS"].includes(e.code ?? "") ? "여기에는 폴더를 만들 권한이 없음" : `폴더를 만들지 못함. (${e.code})`);
  });
  return made;
}

export async function browse(at: string, files: boolean, after = "", word = "") {
  const term = word.trim().normalize("NFC").toLowerCase();
  const matches = (name: string) => !term || name.normalize("NFC").toLowerCase().includes(term);
  if (!at) {
    const places = windows ? "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map((d) => `${d}:\\`) : ["/", os.homedir(), "/Volumes", "/mnt", "/media", "/srv", "/opt"];
    const known = await Promise.all(places.map((p) => Promise.race([fs.readdir(p).then((all) => !!all.length, () => false), new Promise<boolean>((done) => setTimeout(done, 3000, false))])));
    return { at: "", up: null, next: undefined, items: places.filter((p, i) => known[i] && matches(p)).map((p) => ({ name: p, path: p, folder: true })) };
  }
  const all = await fs.readdir(at, { withFileTypes: true }).catch((e: NodeJS.ErrnoException) => { throw new Error(e.code === "ENOENT" ? "폴더가 없음" : `폴더를 읽을 수 없음. (${e.code})`); });
  const items = await Promise.all(all.map(async (e) => ({ name: e.name, path: path.join(at, e.name), folder: e.isDirectory() || (e.isSymbolicLink() && await fs.stat(path.join(at, e.name)).then((s) => s.isDirectory(), () => false)) })));
  const HIDDEN = /^(\$|System Volume Information$|\.Trash|lost\+found$)/i;
  const above = path.dirname(at);
  const byName = new Intl.Collator(undefined, { numeric: true });
  type Key = { name: string; folder: boolean };
  const compare = (a: Key, b: Key) => Number(b.folder) - Number(a.folder) || byName.compare(a.name, b.name) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  const last = { name: after.slice(1), folder: after.startsWith("d") };
  const sorted = items.filter((i) => (i.folder || files) && !HIDDEN.test(i.name) && matches(i.name) && (!after || compare(i, last) > 0)).sort(compare);
  const end = sorted[PAGE - 1];
  return { at, up: above === at ? "" : above, items: sorted.slice(0, PAGE), ...(sorted.length > PAGE && { next: (end.folder ? "d" : "f") + end.name }) };
}
