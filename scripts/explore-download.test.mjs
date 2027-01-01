// Run after build with node --test scripts/explore-download.test.mjs. Only made-up files, in a cloud that this test plays itself.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { createServer, get } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";

const MB = 1e6, PART = 200 * MB, DAY = 864e5, FOLDER = "application/vnd.google-apps.folder", names = [0, 1].map((i) => `Sample-20261230-10000${i}.zip`), lost = "Sample-20261230-100009.zip";
const address = (id) => `https://drive.google.com/drive/folders/${id}`, piece = Buffer.alloc(MB, "x");
const drive = new Map(), sent = {};
const put = (id, parent, name, more = {}) => drive.set(id, { id, name, parents: [parent], mimeType: "application/zip", createdTime: "2026-12-30T10:00:00Z", modifiedTime: "2026-12-30T10:00:00Z", size: String(PART), ...more });
const server = createServer((req, res) => {
  const url = new URL(req.url, "http://x"), at = url.pathname, q = url.searchParams, json = (value, status = 200) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(value)); };
  if (at.endsWith("/token")) return json({ access_token: "made-up", expires_in: 3600 });
  if (at.endsWith("/about")) return json({ storageQuota: { limit: "1000", usage: "400" }, user: { emailAddress: "somebody@example.com" } });
  if (at === "/drive/v3/files") {
    const ask = q.get("q"), parent = /'([^']+)' in parents/.exec(ask)?.[1], tag = /key='([^']+)' and value='([^']+)'/.exec(ask);
    return json({ files: [...drive.values()].filter((f) => (!parent || f.parents[0] === parent) && (!tag || f.appProperties?.[tag[1]] === tag[2])) });
  }
  const one = drive.get(at.split("/").at(-1));
  if (!one) return json({}, 404);
  if (q.get("alt") !== "media") return json(one);
  res.writeHead(200, { "content-length": PART });
  sent[one.id] = 0;
  const go = () => { while (sent[one.id] < PART) { sent[one.id] += MB; if (!res.write(piece)) return void res.once("drain", go); } res.end(); };
  go();
});

test("a file of a cloud is downloaded from the explorer as it comes, and is never held as a whole", { timeout: 60_000 }, async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "fake-explore-download-")));
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const at = `http://127.0.0.1:${server.address().port}`, closes = [server];
  t.after(() => { for (const one of closes) { one.closeAllConnections(); one.close(); } return rm(root, { recursive: true, force: true }); });
  Object.assign(process.env, { BACKUP_DATA_DIR: join(root, "data"), PORT: "3999", BACKUP_GOOGLE_ENDPOINT: at });
  const require = createRequire(import.meta.url), google = (id) => ({ clientId: "x.apps.googleusercontent.com", clientSecret: "x", refreshToken: "x", scope: "https://www.googleapis.com/auth/drive", folder: address(id) });
  put("top", "account", "Backups", { mimeType: FOLDER, size: undefined }); put("card-folder", "top", "Sample", { mimeType: FOLDER, size: undefined });
  const mine = (set, part, parts) => ({ sha256Checksum: "s", appProperties: { backupDashboard: "card", set, part: String(part), parts: String(parts), sha256: "s", done: "yes" } });
  put("whole", "card-folder", names[0], mine("a", 1, 1)); put("lost", "card-folder", lost, mine("c", 1, 1));
  put("first", "card-folder", `${names[1]}.001`, mine("b", 1, 2)); put("second", "card-folder", `${names[1]}.002`, mine("b", 2, 2));
  const log = names.map((message, i) => ({ message, ok: true, at: new Date(Date.now() - (5 - i) * DAY).toISOString(), size: PART, durationMs: 1000, names: { far: message } }));
  const source = join(root, "source"), dest = join(root, "one");
  for (const d of [dest, source, join(root, "data", "history")]) await mkdir(d, { recursive: true });
  const job = { id: "card", name: "Sample", source, dest, type: "folder", method: "zip", keep: 12, enabled: false, more: [{ id: "far", dest: "", drive: google("card-folder"), depot: { id: "gd", sub: "Sample" } }] };
  await writeFile(join(root, "data", "history", "card.jsonl"), log.map((e) => JSON.stringify(e) + "\n").join(""));
  await writeFile(join(root, "data", "backups.json"), JSON.stringify({ depotsSplit: true, jobs: [job], state: {}, logs: { card: log.toReversed() }, depots: [{ id: "gd", name: "Drive", dest: "", drive: google("top") }] }));

  // What the page is told of them, as it asks for them.
  const { roots, listOf } = require("../dist/lib/explore.js"), { JobsController } = require("../dist/server/jobs.controller.js");
  const store = (await roots(true)).stores.find((one) => one.id === "gd"), folder = (await listOf({ path: store.path }, true)).entries.find((one) => one.folder);
  let files = [];
  for (let n = 0; n < 50 && files.filter((one) => one.file).length < 2; n++) { files = (await listOf({ path: folder.path }, true)).entries; await wait(100); }
  const line = (name) => files.find((one) => one.file?.name === name)?.file;
  assert.deepEqual(names.map((name) => [line(name).main, line(name).place, line(name).copy]), names.map((name) => [name, "far", false]));
  assert.equal(line(lost)?.main, undefined); // the log does not know it

  const jobs = new JobsController(), app = require("express")();
  app.get("/get/:pass", (req, res) => { jobs.give(req.params.pass, res).catch(() => res.destroy()); });
  const page = app.listen(0, "127.0.0.1");
  closes.push(page);
  await new Promise((done) => page.once("listening", done));
  const pass = async (name) => (await jobs.download("card", { main: line(name).main, place: line(name).place, stored: name })).pass;
  const fetch = (one) => new Promise((done, no) => get(`http://127.0.0.1:${page.address().port}/get/${one}`, done).on("error", no));

  // A browser that does not take it, as one that asks first whether it may: then the cloud is not read on either.
  const held = await pass(names[0]), before = process.memoryUsage().rss;
  let answer = await fetch(held);
  assert.equal(answer.headers["content-length"], String(PART));
  assert.match(answer.headers["content-disposition"], /^attachment; filename="Sample-/);
  await wait(1000);
  assert.ok(sent.whole < 60 * MB, `${sent.whole / MB} MB were read ahead`);
  assert.equal(jobs.statusOfDownload(held).state, "sending");
  // Stopped from the page.
  jobs.stop(held);
  await new Promise((done) => answer.on("error", () => {}).on("close", done).resume());
  await wait(200);
  assert.equal(jobs.statusOfDownload(held).state, "failed");

  // One in two parts comes as one file.
  const two = await pass(names[1]);
  let got = 0, most = 0;
  answer = await fetch(two);
  for await (const chunk of answer) { got += chunk.length; most = Math.max(most, process.memoryUsage().rss); }
  await wait(200);
  assert.equal(got, 2 * PART);
  assert.equal(jobs.statusOfDownload(two).state, "done");
  assert.ok(most - before < 250 * MB, `${Math.round((most - before) / MB)} MB more memory`);
  t.diagnostic(`read ahead ${sent.whole / MB} MB, ${Math.round((most - before) / MB)} MB more memory for ${got / MB} MB`);
  await assert.rejects(fetch(held)); // once only
});
