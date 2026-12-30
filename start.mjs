// Keeps the dashboard running: run.mjs starts it, and is started afresh when the program asks for that after an update.
// It stays in this process, so the rights it was started with (administrator, the system account) stay too.
import { spawn } from "node:child_process";
import path from "node:path";
import { note, noteEnd } from "./trace.mjs";

const AGAIN = 75; // the same number as in src/lib/version.ts

noteEnd("start");
note("start", `started, pid ${process.pid}`);
for (;;) {
  const code = await new Promise((done) => {
    const child = spawn(process.execPath, [path.join(import.meta.dirname, "run.mjs")], { cwd: import.meta.dirname, stdio: "inherit", env: { ...process.env, BACKUP_RESTART: "yes" } });
    child.on("error", (e) => { note("start", `run.mjs did not start: ${e.message}`); done(1); }).on("exit", (n, signal) => { if (signal) note("start", `run.mjs ended by ${signal}`); done(n ?? 1); });
  });
  note("start", code === AGAIN ? "starting again after an update" : `ends, code ${code}: the dashboard is off`);
  if (code !== AGAIN) process.exit(code);
  delete process.env.BACKUP_OPEN; // the page is open already after an update
}
