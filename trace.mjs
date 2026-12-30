// What start.mjs and run.mjs have to say, in the same files as the log of the dashboard itself: src/lib/log.ts. Never a secret: only what is written out here.
import fs from "node:fs";
import path from "node:path";

export const logDir = path.join(process.env.BACKUP_DATA_DIR || path.join(import.meta.dirname, "data"), "logs");
export function note(who, text) {
  try {
    const at = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, -1).replace("T", " ");
    fs.mkdirSync(logDir, { recursive: true });
    fs.appendFileSync(path.join(logDir, `${at.slice(0, 10)}.log`), `${at} info  [${who}] ${text}\n`);
  } catch { /* the dashboard is worth more than its log */ }
}
// Whatever ends this program from outside leaves a line first: Ctrl+C, a closed window (SIGHUP), the system.
export function noteEnd(who) {
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.once(signal, () => { note(who, `ended from outside (${signal}${signal === "SIGHUP" ? ", window closed" : ""})`); process.kill(process.pid, signal); });
  process.on("uncaughtExceptionMonitor", (e) => note(who, `broke off: ${e?.stack ?? e}`));
}
