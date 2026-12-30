import { appendFileSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { format, inspect } from "node:util";
import { runName } from "./cancel";
import { FIXED } from "./fixed";
import { dayOf, LOG_NAME, type LogFile, older, YEARS } from "./logs-files";

// What the dashboard did, in files: one for each day in data/logs. Started by itself with the PC it has no window, so whatever went wrong is only there.
// Written at once and line by line, so that the last line before a crash is there too. A log that cannot be written never stops anything.
// Everything goes through mask() first: no password, token, key, address of a hook or mail address gets into a file.
const data = process.env.BACKUP_DATA_DIR || path.join(process.cwd(), "data");
const dir = path.join(data, "logs");
const KEEP = path.join(data, "logs.json"); // for how many years the log is kept; without this file for good
export const logDir = dir;
const ALIVE = path.join(dir, "alive"); // touched every minute, gone after an orderly end: what is left of it tells that the program was cut off, and when
const LONGEST = 8000; // letters of one entry

const secrets = new Set<string>();
const SECRET = /pass|secret|token|key|hash|salt|verifier|^url$|^chat$/i;
// Every secret in the settings is known by heart, however it gets into a message.
export function learn(data: unknown, hidden = false) {
  if (typeof data === "string") {
    if (hidden && data.length > 3) for (const one of [data, encodeURIComponent(data), JSON.stringify(data).slice(1, -1)]) secrets.add(one);
  } else if (Array.isArray(data)) for (const one of data) learn(one, hidden);
  else if (data && typeof data === "object") for (const [name, one] of Object.entries(data)) learn(one, SECRET.test(name) && typeof one === "string");
}

export function mask(text: string) {
  for (const one of secrets) if (text.includes(one)) text = text.replaceAll(one, "***");
  return text
    .replace(/\b((?:proxy-)?authorization|(?:set-)?cookie)(["']?\s*[:=]\s*)[^\n]*/gi, "$1$2***")
    .replace(/\b(Bearer|Basic)\s+[\w.~+/=-]+/gi, "$1 ***")
    .replace(/([\w-]*(?:pass(?:word|wd|phrase)?|pwd|secret|token|api[-_ ]?key|access[-_ ]?key|account[-_ ]?key|signature|credential)[\w-]*["']?\s*[:=]\s*)("(?:[^"\\]|\\.)*"?|'[^']*'?|[^\s,;&}]+)/gi, "$1***")
    .replace(/([?&][\w.~%-]+=)[^&\s"'<>)]+/g, "$1***")
    .replace(/(\w:\/\/)[^\s/@]+@/g, "$1***@")
    .replace(/[\p{L}\d._%+-]+@[\p{L}\d-]+(?:\.[\p{L}\d-]+)*\.[a-z]{2,}/giu, "***@***")
    .replace(/backup-dashboard-pc:[\w-]+/g, "***")
    // Long and without a meaning. The ids of backups and folders are not.
    .replace(/(?=[\w+-]*\d)(?=[\w+-]*[a-z])[\w+-]{40,}={0,2}/gi, (one) => (/[\da-f]{8}-[\da-f]{4}-/i.test(one) ? one : "***"));
}

export const today = () => now().slice(0, 10);
const now = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, -1).replace("T", " ");

// A day with very much to say goes on in another file.
let part = 1, current = "";
function fileFor(day: string) {
  if (day !== current) { current = day; part = 1; tidy(); }
  for (;; part++) {
    const file = path.join(dir, `${day}${part > 1 ? `.${part}` : ""}.log`);
    try { if (statSync(file).size < FIXED.logFile) return file; } catch { return file; }
  }
}

// Nothing is deleted unless somebody chose to keep only the last years.
export function keptYears(): number {
  try {
    const { years } = JSON.parse(readFileSync(KEEP, "utf8")) as { years?: unknown };
    return Number.isInteger(years) && (years as number) > 0 && (years as number) <= YEARS ? years as number : 0;
  } catch { return 0; }
}
export function keepYears(years: number) {
  mkdirSync(data, { recursive: true });
  writeFileSync(KEEP, JSON.stringify({ years }));
  tidy();
}

// Who wants to know what was deleted by itself. What went before anybody asked is told then.
let told: ((gone: LogFile[]) => void) | undefined;
const untold: LogFile[] = [];
export function onTidied(tell: (gone: LogFile[]) => void) {
  told = tell;
  if (untold.length) tell(untold.splice(0));
}

// Once a day, with its first line, and when the years were changed. Only what is a log here.
function tidy() {
  try {
    const years = keptYears();
    if (!years) return;
    const files = readdirSync(dir).filter((name) => LOG_NAME.test(name)).map((name) => ({ name, size: statSync(path.join(dir, name)).size }));
    const gone = older(files, years, today()).filter(({ name }) => { try { rmSync(path.join(dir, name)); return true; } catch { return false; } }).sort((a, b) => (dayOf(a.name) < dayOf(b.name) ? -1 : 1));
    if (!gone.length) return;
    if (told) told(gone);
    else untold.push(...gone);
  } catch { /* the next day */ }
}

function put(level: "info" | "warn" | "error", text: string) {
  try {
    const at = now(), name = runName();
    mkdirSync(dir, { recursive: true });
    appendFileSync(fileFor(at.slice(0, 10)), `${at} ${level.padEnd(5)} ${mask(`${name && !text.startsWith(name) ? `[${name}] ` : ""}${text}`).slice(0, LONGEST).replaceAll("\n", "\n    ")}\n`);
  } catch { /* never the reason for anything else to fail */ }
}
const say = (what: unknown[]) => format(...what.map((one) => (typeof one === "object" ? inspect(one, { depth: 4, breakLength: 200 }) : one)));
export const log = (...what: unknown[]) => put("info", say(what));
export const warn = (...what: unknown[]) => put("warn", say(what));
export const fail = (...what: unknown[]) => put("error", say(what));

// From here on what goes to the window goes into the file too, and the end of the program leaves a line, whatever ends it.
export function keepLog() {
  for (const [name, level] of [["log", "info"], ["warn", "warn"], ["error", "error"]] as const) {
    const before = console[name].bind(console);
    console[name] = (...what: unknown[]) => { before(...what); put(level, say(what)); };
  }
  const last = (() => { try { return readFileSync(ALIVE, "utf8"); } catch { return ""; } })();
  if (last) warn(`the last run ended without a word: cut off, switched off or ended by force. It last lived at ${last}`);
  const alive = () => { try { mkdirSync(dir, { recursive: true }); writeFileSync(ALIVE, now()); } catch { /* only a hint */ } };
  alive();
  setInterval(alive, 60_000).unref();
  process.on("uncaughtExceptionMonitor", (e, origin) => fail(origin === "unhandledRejection" ? "broke off, nobody waited for this:" : "broke off:", e));
  process.on("exit", (code) => {
    put(code && code !== 75 ? "error" : "info", `ended, code ${code}${code === 75 ? " (starts again with the new version)" : ""}, after ${Math.round(process.uptime() / 60)} min`);
    try { rmSync(ALIVE, { force: true }); } catch { /* then the next start says it wrongly */ }
  });
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, () => {
    warn(`ended from outside (${signal}${signal === "SIGHUP" ? ", window closed" : ""})`);
    try { rmSync(ALIVE, { force: true }); } catch { /* as above */ }
    process.kill(process.pid, signal);
  });
}
