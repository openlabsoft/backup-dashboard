import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import { createGunzip } from "node:zlib";
import type { Spec } from "./drill-box";
import { type InDocker, inDocker } from "./drill-kinds";
import { type Item } from "./drill-tar";
import { exec } from "./exec";
import { partsOf } from "./extra";
import { system, windows } from "./platform";
import type { Job } from "./types";
import { walk } from "./zip";

// What is known of a program on the PC of its backup, and how the unpacked backup is laid out for its container. The other half, in the container, is drill-recipes.ts.
export type Maker = { version: string; platform?: string };

// Which version made the backups: kept with each of them, and asked for otherwise.
export async function makerOf(job: Job): Promise<string | undefined> {
  if (!inDocker(job.type)) return undefined;
  const say = async (args: string[]) => (job.program ? (await exec(job.program, args, { timeout: 20_000 }).catch(() => null))?.output ?? "" : "");
  if (job.type === "perforce") return /P4D\/([^/\s]+\/20\d\d\.\d)/.exec(await say(["-V"]))?.[1];
  const own = /version v?(\d+\.\d+\.\d+(-rc\d+)?)/i.exec(await say(["--version"]))?.[1];
  if (own || !job.healthUrl) return own;
  const url = new URL("/api/v1/version", job.healthUrl);
  const said = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(5000) }).then((r) => r.json() as Promise<{ version?: string }>, () => null).catch(() => null);
  return /^v?(\d+\.\d+\.\d+(-rc\d+)?)/.exec(said?.version ?? "")?.[1];
}
export function readMaker(type: string, maker: string): Maker {
  if (type !== "perforce") return { version: maker };
  const [where = "", version = ""] = maker.split("/");
  return { version, platform: /^NT/i.test(where) ? "windows" : /^(DARWIN|MACOS)/i.test(where) ? "mac" : "linux" };
}

type Ini = Map<string, Map<string, string>>;
export function readIni(text: string): Ini {
  const all: Ini = new Map([["", new Map()]]);
  let now = all.get("")!;
  for (const line of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const head = /^\s*\[(.+?)\]\s*$/.exec(line)?.[1].trim().toLowerCase();
    if (head !== undefined) { now = all.get(head) ?? new Map(); all.set(head, now); continue; }
    const [, key, value] = /^\s*([A-Za-z_]+)\s*=\s*(.*?)\s*$/.exec(line) ?? [];
    if (key) now.set(key.toUpperCase(), value.replace(/^(["`'])(.*)\1$/, "$2"));
  }
  return all;
}

const KINDS: Record<string, string> = { mysql: "MySQL", postgres: "PostgreSQL", mssql: "MS SQL" };
const otherBase = (ini: Ini) => { const kind = ini.get("database")?.get("DB_TYPE")?.toLowerCase(); return !kind || kind === "sqlite3" ? "" : `Gitea의 데이터베이스가 ${KINDS[kind] ?? kind}라서 도커 복원 불가. SQLite만 가능`; };
// Why this backup cannot be put back in Docker, though its program can.
export async function unfit(job: Job): Promise<string> {
  if (job.type !== "gitea" || !job.configFile) return "";
  return fs.readFile(job.configFile, "utf8").then((text) => otherBase(readIni(text)), () => "");
}

const BOX = "/bd/files";
type Packed = { options: Spec["options"]; files: AsyncIterable<Item>; size: number };
const list = async (into: string) => {
  const all: { name: string; folder: boolean; size: number }[] = [];
  for await (const e of walk(into, [])) all.push({ name: e.name.split(path.sep).join("/"), folder: !!e.folder, size: e.folder ? 0 : (await fs.stat(path.join(into, e.name))).size });
  return all;
};

// Every folder comes before what is in it.
async function* lay(into: string, all: Awaited<ReturnType<typeof list>>, rename: (name: string) => Buffer, more: Item[] = []): AsyncGenerator<Item> {
  yield { name: "bd", size: 0, folder: true };
  yield { name: "bd/files", size: 0, folder: true };
  yield* more;
  const made = new Set<string>();
  for (const { name, folder, size } of all) {
    const parts = name.split("/");
    for (let n = 1; n < parts.length + Number(folder); n++) {
      const up = parts.slice(0, n).join("/");
      if (made.has(up)) continue;
      made.add(up);
      yield { name: rename(up), size: 0, folder: true };
    }
    if (!folder) yield { name: rename(name), size, from: path.join(into, name) };
  }
}
const same = (name: string) => Buffer.from(`bd/files/${name}`);

// ---- Gitea ----

async function packGitea(job: Job, into: string): Promise<Packed> {
  const all = await list(into), names = new Set(all.map(({ name }) => name)), size = all.reduce((n, one) => n + one.size, 0);
  const dumped = names.has("gitea-db.sql");
  const parts = partsOf(job);
  const plain = (at: string) => { const s = at.replaceAll("\\", "/").replace(/\/+$/, ""); return windows ? s.toLowerCase() : s; };
  // Where a folder of the real Gitea is in the backup.
  const inside = (at: string) => {
    for (const { from, as } of parts) {
      const home = plain(from), its = plain(at);
      if (its !== home && !its.startsWith(`${home}/`)) continue;
      return [as, at.replaceAll("\\", "/").replace(/\/+$/, "").slice(home.length + 1)].filter(Boolean).join("/");
    }
  };
  const config = dumped ? "app.ini" : [inside(job.configFile ?? ""), "custom/conf/app.ini"].find((one) => one && names.has(one));
  if (!config && dumped) throw new Error("백업에 app.ini가 없음");
  const ini = readIni(await fs.readFile(config ? path.join(into, config) : job.configFile!, "utf8"));
  const other = otherBase(ini);
  if (other) throw new Error(other);
  const get = (section: string, key: string) => ini.get(section)?.get(key) ?? "";
  const work = get("", "WORK_PATH") || job.source;
  const at = (value: string) => inside(path.isAbsolute(value) ? value : path.join(work, value));
  const data = dumped ? "data" : at(get("server", "APP_DATA_PATH") || "data") ?? "data";
  const own = (value: string, usual: string) => (value ? at(value) : `${data}/${usual}`); // what the settings do not name lies in the folder of the data
  const repos = dumped ? "repos" : own(get("repository", "ROOT"), "gitea-repositories") ?? "";
  const db = dumped ? "" : own(get("database", "PATH"), "gitea.db") ?? "";
  if (!dumped && !names.has(db)) throw new Error("백업에 Gitea의 데이터베이스가 없음");
  const options = { repos: `${BOX}/${repos}`, db: dumped ? "/bd/work/data/gitea.db" : `${BOX}/${db}`, ...(dumped && { sql: `${BOX}/gitea-db.sql` }) };
  const lfs = dumped ? `${data}/lfs` : own(get("lfs", "PATH") || get("server", "LFS_CONTENT_PATH"), "lfs") ?? `${data}/lfs`;
  // Its cookies have names of their own: a browser does not tell apart the ports of one PC, and would forget who is signed in at the real one.
  // Settings of its own. Of the real ones only what it takes to read the data: no mail, no mirror, nothing that runs by itself.
  const secret = (section: string, key: string) => (get(section, key) ? [`${key} = ${get(section, key)}`] : []);
  const text = [
    "RUN_USER = git", "RUN_MODE = prod", "WORK_PATH = /bd/work",
    "[database]", "DB_TYPE = sqlite3", `PATH = ${options.db}`,
    "[repository]", `ROOT = ${options.repos}`,
    "[server]", "PROTOCOL = http", "HTTP_ADDR = 127.0.0.1", "HTTP_PORT = 3000", "ROOT_URL = http://127.0.0.1:3000/", "DISABLE_SSH = true", "SSH_ROOT_PATH = /bd/home/.ssh", "OFFLINE_MODE = true", `APP_DATA_PATH = ${BOX}/${data}`,
    "[lfs]", `PATH = ${BOX}/${lfs}`,
    "[security]", "INSTALL_LOCK = true", "COOKIE_REMEMBER_NAME = backup_dashboard_remember", ...secret("security", "SECRET_KEY"), ...secret("security", "INTERNAL_TOKEN"),
    "[oauth2]", "ENABLED = false", ...secret("oauth2", "JWT_SECRET"),
    ...["mailer", "email.incoming", "mirror", "actions", "cron", "cron.update_checker", "federation", "metrics"].flatMap((one) => [`[${one}]`, "ENABLED = false"]),
    "[webhook]", "ALLOWED_HOST_LIST = loopback",
    "[indexer]", "ISSUE_INDEXER_TYPE = db", "REPO_INDEXER_ENABLED = false",
    "[session]", "PROVIDER = memory", "COOKIE_NAME = backup_dashboard_gitea", "[queue]", "TYPE = channel", "[log]", "MODE = console", "LEVEL = Warn", "",
  ].join("\n");
  const conf = Buffer.from(text);
  return { options, size, files: lay(into, all, same, [{ name: "bd/conf", size: 0, folder: true }, { name: "bd/conf/app.ini", size: conf.length, data: conf }]) };
}

// ---- Perforce ----

const PAGES: Record<string, string> = { 949: "euc-kr", 932: "shift_jis", 936: "gbk", 950: "big5", 1250: "windows-1250", 1251: "windows-1251", 1252: "windows-1252" };
// The names of files as the bytes they had in the code page of a Windows PC. Node can only read such a page, so it is read once as a whole.
export function inPage(page: string): (text: string) => Buffer {
  const name = PAGES[page];
  if (!name) return (text) => Buffer.from(text);
  const decoder = new TextDecoder(name), back = new Map<string, Buffer>();
  const add = (bytes: number[]) => { const sign = decoder.decode(Uint8Array.from(bytes)); if ([...sign].length === 1 && sign !== "\uFFFD" && !back.has(sign)) back.set(sign, Buffer.from(bytes)); };
  for (let a = 0; a < 256; a++) add([a]);
  if (!name.startsWith("windows")) for (let a = 0x81; a < 0xff; a++) for (let b = 0x40; b < 0xff; b++) add([a, b]);
  // Windows added the Korean syllables that the old page does not have, one after the other, in the places that were free. Node does not know those.
  if (page === "949") {
    let high = 0x81, low = 0x41;
    for (let code = 0xac00; code <= 0xd7a3; code++) {
      const sign = String.fromCharCode(code);
      if (back.has(sign)) continue;
      back.set(sign, Buffer.from([high, low]));
      low = low === 0x5a ? 0x61 : low === 0x7a ? 0x81 : low + 1;
      if (low > (high > 0xa0 ? 0xa0 : 0xfe)) { high++; low = 0x41; }
    }
  }
  return (text) => Buffer.concat([...text].map((sign) => back.get(sign) ?? Buffer.from(sign)));
}
async function codePage() {
  const { output } = await exec("reg.exe", ["query", "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Nls\\CodePage", "/v", "ACP"]);
  return /ACP\s+REG_SZ\s+(\d+)/.exec(output)?.[1] ?? "";
}
// Whether the server keeps its names in Unicode. It is said near the start of a checkpoint.
async function isUnicode(into: string, checkpoint: boolean) {
  if (!checkpoint) return fs.readFile(path.join(into, "db.counters"), "latin1").then((text) => text.includes("unicode"), () => false);
  const source = createReadStream(path.join(into, "checkpoint.gz")), text = source.pipe(createGunzip());
  source.on("error", (e) => text.destroy(e));
  let yes = false, inside = false;
  try {
    for await (const line of createInterface({ input: text, crlfDelay: Infinity })) {
      if (line.includes(" @db.counters@ ")) { inside = true; if (/ @unicode@ @[1-9]/.test(line)) { yes = true; break; } }
      else if (inside) break;
    }
  } catch { /* what is wrong with it is told when it is put back */ }
  source.destroy();
  return yes;
}

async function packPerforce(job: Job, into: string, platform = system as string): Promise<Packed> {
  const all = await list(into), size = all.reduce((n, one) => n + one.size, 0), names = new Set(all.map(({ name }) => name));
  const checkpoint = names.has("checkpoint.gz");
  if (!checkpoint && ![...names].some((name) => /^db\.rev$/i.test(name))) throw new Error("백업에 체크포인트나 데이터베이스가 없음");
  // On Windows and the Mac big and small letters are the same. Linux then looks for all in small ones.
  const fold = platform !== "linux", bytes = platform === "windows" && windows && !await isUnicode(into, checkpoint) ? inPage(await codePage()) : (text: string) => Buffer.from(text);
  const small = (name: string) => (fold ? name.replace(/[A-Z]/g, (sign) => sign.toLowerCase()) : name);
  return {
    size,
    options: { root: checkpoint ? `${BOX}/files` : BOX, source: job.source, ...(checkpoint && { checkpoint: `${BOX}/checkpoint.gz` }), ...(fold && { fold: "yes" }), ...(platform === "windows" && { crlf: "yes" }) },
    files: lay(into, all, (name) => bytes(`bd/files/${small(name)}`)),
  };
}

export const pack = (job: Job, into: string, { platform }: Maker): Promise<Packed> => (({ gitea: packGitea, perforce: packPerforce }) satisfies Record<InDocker, unknown>)[job.type as InDocker](job, into, platform);
