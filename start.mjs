// Keeps the dashboard running: run.mjs starts it, and is started afresh when the program asks for that after an update.
// It stays in this process, so the rights it was started with (administrator, the system account) stay too.
import { spawn } from "node:child_process";
import path from "node:path";

const AGAIN = 75; // the same number as in src/lib/version.ts

for (;;) {
  const code = await new Promise((done) => {
    const child = spawn(process.execPath, [path.join(import.meta.dirname, "run.mjs")], { cwd: import.meta.dirname, stdio: "inherit", env: { ...process.env, BACKUP_RESTART: "yes" } });
    child.on("error", () => done(1)).on("exit", (n) => done(n ?? 1));
  });
  if (code !== AGAIN) process.exit(code);
  delete process.env.BACKUP_OPEN; // the page is open already after an update
}
