// Run after build with node --test scripts/upload-speed.test.mjs. Only made-up files, in clouds that this test plays itself.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { setTimeout as wait } from "node:timers/promises";

const root = await mkdtemp(join(tmpdir(), "fake-speed-")), MB = 1024 ** 2;
const sha = (data) => createHash("sha256").update(data).digest("hex");
const got = [], seen = []; // what came in and when; every request with a body
const sessions = new Map(), sums = new Map();
let refuse, last;
const server = createServer((req, res) => void answer(req, res).catch(() => res.destroy()));
async function answer(req, res) {
  const url = new URL(req.url, "http://x"), at = decodeURIComponent(url.pathname), q = url.searchParams;
  if (refuse?.(req)) { res.writeHead(403, { "content-type": "application/xml" }); return res.end("<Error><Code>AccessDenied</Code></Error>"); }
  const parts = [];
  for await (const part of req) { got.push({ at: Date.now(), n: part.length }); parts.push(part); }
  const body = Buffer.concat(parts), json = (value, status = 200, headers = {}) => { res.writeHead(status, { "content-type": "application/json", ...headers }); res.end(JSON.stringify(value)); };
  if (body.length) { seen.push({ at, length: req.headers["content-length"], coded: req.headers["transfer-encoding"], n: body.length }); last = body; }
  if (at.endsWith("/token")) return json({ access_token: "made-up", expires_in: 3600 });
  // Google Drive
  if (at === "/upload/drive/v3/files") {
    if (q.get("uploadType") === "multipart") { const edge = /boundary=(\S+)/.exec(req.headers["content-type"])[1], text = body.toString("latin1").split(`--${edge}`)[2]; return json({ id: "small", sha256Checksum: sha(Buffer.from(text.slice(text.indexOf("\r\n\r\n") + 4, -2), "latin1")) }); }
    const session = `/session/${sessions.size}`;
    sessions.set(session, { all: [], size: Number(req.headers["x-upload-content-length"]) });
    return json({}, 200, { location: here + session });
  }
  if (at.startsWith("/session/")) {
    const s = sessions.get(at);
    s.all.push(body);
    const n = s.all.reduce((sum, b) => sum + b.length, 0);
    if (n < s.size) { res.writeHead(308, { range: `bytes=0-${n - 1}` }); return res.end(); }
    return json({ id: "big", sha256Checksum: sha(Buffer.concat(s.all)) });
  }
  if (at === "/drive/v3/files/big") return json({ sha256Checksum: sha(Buffer.concat([...sessions.values()].at(-1).all)) });
  // Dropbox
  if (at.startsWith("/2/")) return json({ content_hash: sums.get("dropbox") });
  // OneDrive
  if (at.startsWith("/v1.0/me/drive/")) return json({ id: "1", size: body.length, file: {} });
  res.writeHead(200, { etag: '"e"' });
  res.end();
}
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const here = `http://127.0.0.1:${server.address().port}`;
after(() => { server.closeAllConnections(); server.close(); return rm(root, { recursive: true, force: true }); });
Object.assign(process.env, { BACKUP_DATA_DIR: join(root, "data"), BACKUP_PATIENCE_MS: "1500", BACKUP_GOOGLE_ENDPOINT: here, BACKUP_S3_ENDPOINT: here, BACKUP_DROPBOX_ENDPOINT: here, BACKUP_ONEDRIVE_ENDPOINT: here, BACKUP_AZURE_ENDPOINT: here });
await mkdir(join(root, "data"));
const require = createRequire(import.meta.url), lib = (name) => require("../dist/lib/" + name + ".js");
const { setSpeed } = lib("upload-speed"), { parseSpeed, speedAt } = lib("speed"), { upload } = lib("bucket"), { newRun, within, watch, slowed } = lib("cancel");
const all = (mb) => setSpeed({ on: true, slots: [], rest: mb });
const file = async (n) => { const data = randomBytes(n), at = join(root, `f${n}`); await writeFile(at, data); return { at, n, sum: sha(data), data }; };
const s3 = (kind, more = {}) => ({ kind, bucket: "b", region: "x", accessKey: "a", secretKey: Buffer.from(kind).toString("base64"), prefix: "", ...more });
const sendTo = (s3, f, key = "k.zip") => upload(s3, f.at, f.n, key, f.sum, () => {});
const timed = async (work) => { got.length = seen.length = 0; const from = Date.now(); await work(); return (Date.now() - from) / 1000; };
const near = (seconds, wanted) => assert.ok(seconds > wanted * 0.9 - 0.11 && seconds < wanted * 1.35, `${seconds} s instead of ${wanted} s`);

test("the times of the day", () => {
  const speed = parseSpeed({ on: true, rest: "", slots: [{ from: "22:00", to: "06:00", mb: "50" }, { from: "09:00", to: "18:00", mb: 10 }] });
  assert.deepEqual([0, 359, 360, 539, 540, 1079, 1080, 1320].map((m) => speedAt(speed, m)), [50, 50, null, null, 10, 10, null, 50]);
  assert.equal(speedAt({ ...speed, on: false }, 600), null);
  assert.equal(speedAt(parseSpeed({ on: true, rest: 3, slots: [{ from: "09:00", to: "00:00", mb: 7 }] }), 1439), 7);
  for (const slots of [[{ from: "09:00", to: "18:00", mb: 1 }, { from: "17:59", to: "19:00", mb: 1 }], [{ from: "22:00", to: "06:00", mb: 1 }, { from: "05:00", to: "07:00", mb: 1 }], [{ from: "09:00", to: "09:00", mb: 1 }], [{ from: "09:00", to: "10:00", mb: 0 }], [{ from: "9", to: "10:00", mb: 1 }]])
    assert.throws(() => parseSpeed({ on: true, rest: null, slots }));
});

test("every cloud keeps to it, and gets what was sent with its length", async () => {
  lib("signin"); // the passes come from the made-up server too
  const f = await file(3 * MB), drive = lib("drive"), sum = lib("sums");
  sums.set("dropbox", sum.sumOfBuffer(sum.dropboxSum, f.data));
  const signed = { bucket: "", accessKey: "app" };
  const job = { id: "j", drive: { folder: "x", clientId: "x.apps.googleusercontent.com", clientSecret: "x", refreshToken: "x" } };
  const ways = {
    aws: () => sendTo(s3("aws"), f), r2: () => sendTo(s3("r2"), f), azure: () => sendTo(s3("azure"), f),
    dropbox: () => sendTo(s3("dropbox", signed), f), onedrive: () => sendTo(s3("onedrive", signed), f),
    google: () => drive.upload(job, f.at, { from: 0, size: f.n, meta: { name: "k", parents: [], mimeType: "application/zip", appProperties: {} } }, () => {}, async () => {}),
  };
  for (const [name, way] of Object.entries(ways)) {
    all(6);
    near(await timed(way), 0.5);
    for (const s of seen.filter((s) => s.n >= f.n)) assert.deepEqual([s.length, s.coded], [String(s.n), undefined], name);
    assert.ok(name === "google" ? last.includes(f.data) : last.equals(f.data), name);
    setSpeed(undefined);
    assert.ok(await timed(way) < 0.3, `${name} without a limit`);
  }
});

test("a big one in pieces, longer than the patience for one of them", async () => {
  const f = await file(25 * MB);
  all(10);
  near(await timed(() => lib("drive").upload({ id: "j", drive: { folder: "x", clientId: "x.apps.googleusercontent.com", clientSecret: "x", refreshToken: "x" } }, f.at, { from: 0, size: f.n, meta: { name: "k", parents: [], mimeType: "application/zip", appProperties: {} } }, () => {}, async () => {})), 2.5);
  assert.ok(Buffer.concat([...sessions.values()].at(-1).all).equals(f.data));
});

test("several at once share it, and nobody waits for the others to end", async () => {
  const f = await file(3 * MB), ends = [];
  all(9);
  near(await timed(() => Promise.all([1, 2, 3, 4].map((n) => sendTo(s3("aws"), f, `k${n}`).then(() => ends.push(Date.now()))))), 12 / 9);
  assert.ok(Math.max(...ends) - Math.min(...ends) < 400, "all at about the same time");
  const from = got[0].at, second = got.filter((g) => g.at - from < 1000).reduce((sum, g) => sum + g.n, 0) / MB;
  assert.ok(second < 9 * 1.35, `${second} MB in the first second`);
});

test("what is under way follows a change at once", async () => {
  const f = await file(12 * MB);
  all(4);
  near(await timed(() => Promise.all([sendTo(s3("aws"), f), wait(1000).then(() => all(40))])), 1.2);
  all(40);
  near(await timed(() => Promise.all([sendTo(s3("aws"), f), wait(200).then(() => all(8))])), 0.7);
});

test("many small ones count too", async () => {
  const f = await file(10 * 1024);
  all(1);
  near(await timed(() => Promise.all(Array.from({ length: 100 }, (_, i) => sendTo(s3("aws"), f, `s${i}`)))), 0.88);
});

test("the time it waits counts neither as standing still nor for the longest time of a backup", async () => {
  const f = await file(3 * MB), run = newRun();
  all(1);
  const end = watch(run, 1.2 / 3600); // 1.2 seconds
  await within(run, async () => { near(await timed(() => sendTo(s3("aws"), f)), 3); assert.ok(slowed() > 2400); }).finally(end);
  assert.equal(run.late, undefined);
});

test("a cancel ends it at once, and a refusal is told as one", async () => {
  const f = await file(3 * MB), run = newRun();
  all(1);
  const from = Date.now();
  setTimeout(() => run.abort.abort(), 300);
  await assert.rejects(within(run, () => sendTo(s3("aws"), f)), /백업 취소/);
  assert.ok(Date.now() - from < 700);
  refuse = (req) => req.method === "PUT";
  await assert.rejects(sendTo(s3("aws"), f), /권한이 없음/);
  refuse = undefined;
});
