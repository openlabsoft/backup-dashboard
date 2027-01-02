import { AsyncResource } from "node:async_hooks";
import fs from "node:fs/promises";
import { Worker } from "node:worker_threads";
import { check, count, signal } from "./cancel";

// A dump of a SQLite database, a text with one order after the other, made into a database file again. By somebody else: a big one would hold up the whole program.
// An order ends with a ";" that is neither in a text, a name nor a remark.
const LOAD = `const { parentPort, workerData } = require("node:worker_threads"); process.removeAllListeners("warning"); process.on("warning", () => {});
const { DatabaseSync } = require("node:sqlite"), { createReadStream } = require("node:fs");
(async () => {
  const db = new DatabaseSync(workerData.to, { enableForeignKeyConstraints: false, enableDoubleQuotedStringLiterals: true });
  db.exec("PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF; BEGIN");
  const NEXT = /['"\`;]|--|\\/\\*/g;
  let text = "", from = 0, at = 0, inside = "", done = 0;
  const order = (sql) => { if (!/^\\s*(BEGIN|COMMIT)\\b/i.test(sql)) db.exec(sql); };
  const read = () => {
    for (;;) {
      if (inside) {
        const close = inside === "--" ? "\\n" : inside === "/*" ? "*/" : inside, end = text.indexOf(close, at);
        if (end < 0) { at = Math.max(at, text.length - close.length + 1); return; }
        at = end + close.length; inside = "";
        continue;
      }
      NEXT.lastIndex = at;
      const next = NEXT.exec(text);
      if (!next) { at = Math.max(at, text.length - 1); return; }
      at = next.index + next[0].length;
      if (next[0] === ";") { order(text.slice(from, at)); from = at; } else inside = next[0];
    }
  };
  for await (const part of createReadStream(workerData.from, { encoding: "utf8", highWaterMark: 1 << 20 })) {
    text = text.slice(from) + part; at -= from; from = 0;
    read();
    parentPort.postMessage({ done: (done += Buffer.byteLength(part)) });
  }
  if (inside && inside !== "--") throw new Error("cut");
  if (text.slice(from).trim()) order(text.slice(from));
  db.exec("COMMIT; PRAGMA journal_mode = DELETE");
  const wrong = db.prepare("PRAGMA integrity_check").all().map((r) => Object.values(r)[0]);
  if (wrong.length !== 1 || wrong[0] !== "ok") throw new Error(wrong.slice(0, 3).join(", "));
  const names = new Set(db.prepare("SELECT lower(name) AS name FROM sqlite_master WHERE type = 'table'").all().map(({ name }) => name));
  db.close();
  const gone = workerData.needs.find((name) => !names.has(name));
  parentPort.postMessage({ end: gone ? "no table " + gone : "" });
})().catch((e) => parentPort.postMessage({ end: e.message || "failed" }));`;

// needs: tables that have to be there afterwards.
export async function loadSqlite(from: string, to: string, needs: string[]) {
  const { size } = await fs.stat(from), stop = signal();
  check();
  const worker = new Worker(LOAD, { eval: true, workerData: { from, to, needs } }), end = () => void worker.terminate();
  stop?.addEventListener("abort", end, { once: true });
  try {
    const wrong = await new Promise<string>((done, no) => worker
      .on("message", AsyncResource.bind(({ done: bytes, end }: { done?: number; end?: string }) => { if (end !== undefined) done(end); else count(bytes!, size, "bytes", { share: (bytes! / (size || 1)) * 0.95 }); }))
      .once("error", no).once("exit", () => done("중간에 멈춤")));
    check();
    if (wrong === "cut") throw new Error("데이터베이스 덤프가 중간에 끊김");
    if (wrong) throw new Error(`데이터베이스를 되살리지 못함. ${wrong}`);
  } finally {
    stop?.removeEventListener("abort", end);
    await worker.terminate();
  }
}