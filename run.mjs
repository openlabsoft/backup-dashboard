// Starts the dashboard once, on the port in settings.json. Does nothing if it is already running.
// Installs and builds first when the code is newer than what was built. An update that does not build is taken back.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { logDir, note, noteEnd } from "./trace.mjs";

const root = import.meta.dirname;
noteEnd("run");
const dataDir = process.env.BACKUP_DATA_DIR || path.join(root, "data");
const builtFile = path.join(dataDir, "built.json"); // { head, lock }: what node_modules and dist were made from
const updateFile = path.join(dataDir, "update.json"); // { from, ok?, message? }: the last update, written by src/lib/version.ts
const program = path.join(root, "dist", "server", "main.js");

const load = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    return null;
  }
};
const save = (file, value) => {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
};
// The folder can belong to someone else than the account this runs as.
const git = (...args) => execFileSync("git", ["-c", `safe.directory=${root.replaceAll("\\", "/")}`, "-C", root, ...args], { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }).trim();
const head = () => {
  try {
    return git("rev-parse", "HEAD");
  } catch {
    return null; // copied without git: it cannot be updated, but it runs
  }
};
const lock = () => createHash("sha256").update(fs.readFileSync(path.join(root, "package-lock.json"))).digest("hex");

const inUse = (port) =>
  new Promise((done) => {
    const socket = net.connect(port, "127.0.0.1");
    socket.once("connect", () => { socket.destroy(); done(true); }).once("error", () => done(false));
  });

// Asked for by start-with-open-browser. Not as administrator: on Windows Explorer opens it, elsewhere the account that called sudo.
function openPage() {
  const url = `http://localhost:${port}`;
  const [file, ...args] = process.platform === "win32" ? ["explorer.exe", url] : [process.platform === "darwin" ? "open" : "xdg-open", url];
  const other = process.platform !== "win32" && process.getuid() === 0 && process.env.SUDO_USER;
  const keep = ["DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS"].flatMap((k) => (process.env[k] ? [`${k}=${process.env[k]}`] : []));
  const child = other ? spawn("sudo", ["-u", other, "env", ...keep, file, ...args], { stdio: "ignore", detached: true }) : spawn(file, args, { stdio: "ignore", detached: true });
  child.on("error", () => console.log(url)).unref(); // without a browser the address has to do
}

function prepare() {
  const built = load(builtFile);
  const now = { head: head(), lock: lock() };
  const install = !fs.existsSync(path.join(root, "node_modules")) || built?.lock !== now.lock;
  const build = install || !fs.existsSync(program) || (now.head && built?.head !== now.head);
  if (!build) return true;
  if (install) {
    console.log("Installing what is needed. / 필요한 부품을 설치합니다.");
    if (spawnSync("npm install --include=dev --no-audit --no-fund", { cwd: root, stdio: "inherit", shell: true }).status !== 0) { note("run", "npm install failed"); return false; }
  }
  console.log("Building. This takes a moment. / 프로그램을 만드는 중입니다. 잠깐 걸립니다.");
  fs.rmSync(program, { force: true }); // a build that is cut off does not count
  note("run", `building ${now.head?.slice(0, 7) ?? ""}`);
  if (spawnSync("npm run build", { cwd: root, stdio: "inherit", shell: true }).status !== 0) { note("run", "npm run build failed"); return false; }
  save(builtFile, now);
  return true;
}

const { port } = JSON.parse(fs.readFileSync(path.join(root, "settings.json"), "utf8").replace(/^\uFEFF/, ""));
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("settings.json: port must be a number from 1 to 65535");
const open = process.env.BACKUP_OPEN === "yes";
if (await inUse(port)) {
  console.log(`Port ${port} is already in use.`);
  note("run", `port ${port} is already in use: not started a second time`);
  if (open) openPage();
  process.exit(0);
}

const update = load(updateFile);
const pending = update?.from && update.ok === undefined;
let ready = prepare();
if (pending) {
  if (ready) save(updateFile, { ...update, ok: true });
  else {
    console.log("The new version does not build. Going back to the one before. / 새 버전을 만들지 못해 이전 버전으로 되돌립니다.");
    try {
      git("reset", "--keep", update.from); // keeps files that were changed on this PC
      ready = prepare();
    } catch (e) {
      console.error(e.message);
    }
    note("run", `the new version does not build, ${ready ? "back to the one before" : "and going back failed too"}`);
    save(updateFile, { ...update, ok: false, message: ready ? "새 버전을 만들지 못해 이전 버전으로 되돌렸습니다." : "새 버전을 만들지 못했고 되돌리지도 못했습니다." });
  }
}
if (!ready) {
  console.error("The program could not be built. See the messages above. / 프로그램을 만들지 못했습니다. 자세한 내용은 위에 있습니다.");
  process.exit(1);
}
fs.mkdirSync(logDir, { recursive: true });
// When Node itself breaks down, for example without memory left, it writes a report to the log folder.
const flags = ["--report-on-fatalerror", "--report-exclude-env", "--report-exclude-network", `--report-directory=${logDir}`];
spawn(process.execPath, [...flags, program], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: "inherit" }).on("exit", (code, signal) => {
  note("run", `the dashboard ended, ${signal ? `by ${signal}` : `code ${code}`}`);
  process.exit(code ?? 1);
});
if (open) {
  while (!(await inUse(port))) await new Promise((done) => setTimeout(done, 300)); // ends with the program when that does not start
  openPage();
}
