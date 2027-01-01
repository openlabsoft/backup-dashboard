// Run after build. Only made-up cards, folders and passwords in folders of its own. The backup of the dashboard itself, made on one PC and put in on another: each is a process with its own data folder.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test, { after } from "node:test";
import { promisify } from "node:util";
import { gunzipSync, gzipSync } from "node:zlib";

const root = await mkdtemp(join(import.meta.dirname, "fake-self-")), at = (...names) => join(root, ...names);
after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }));
const run = (data, work, arg) => promisify(execFile)(process.execPath, ["-e", `const lib = (n) => require(${JSON.stringify(join(import.meta.dirname, "..", "dist", "lib"))} + "/" + n + ".js"); const arg = ${JSON.stringify(arg ?? null)}; (${work})(lib, arg, require).then((v) => { require("node:fs").writeSync(1, "\\n@@" + JSON.stringify(v ?? null)); process.exit(0); }, (e) => { require("node:fs").writeSync(1, "\\n@@" + JSON.stringify({ error: e.message })); process.exit(0); });`], { env: { ...process.env, BACKUP_DATA_DIR: at(data), BACKUP_QUIET_MS: "0", PORT: "3998" }, maxBuffer: 2 ** 26 }).then(({ stdout }) => JSON.parse(stdout.split("\n@@").at(-1)));
const unpack = (file) => JSON.parse(gunzipSync(file).toString("utf8"));

const SECRETS = ["made-up-password-1", "made-up-client-secret", "made-up-refresh-token", "made-up-s3-secret", "made-up-mail-password", "123:made-up-telegram", "https://hooks.example/made-up", "made-up-phone-key", "made-up-pc-key", "made-up-hash", "made-up-boss", "made-up-relay", "made-up cloud pass 1", "old cloud pass"], LOCK = { on: true, id: "lock0001", passes: ["made-up cloud pass 1", "old cloud pass"] };
const google = { clientId: "x.apps.googleusercontent.com", clientSecret: SECRETS[1], refreshToken: SECRETS[2], scope: "https://www.googleapis.com/auth/drive", folder: "https://drive.google.com/drive/folders/fake" };
const s3 = { clientId: "", folder: "fake/x", s3: { kind: "wasabi", region: "eu", bucket: "fake", prefix: "x", accessKey: "id", secretKey: SECRETS[3] } };
const card = (id, more) => ({ id, name: `Card ${id}`, type: "folder", method: "copy", prefix: id, source: at("source"), tempDir: at("temp"), address: "", program: "", dest: at("places", id), days: 1, keep: 2, time: "02:00", retryMinutes: 10, enabled: true, scheduledFrom: "2026-01-01T00:00:00.000Z", ...more });
const entry = (n) => ({ ok: true, at: `2026-12-0${n}T02:00:00.000Z`, message: `2026-12-0${n}_020000`, size: 5, durationMs: 1000 });
const old = {
  jobs: [card("here", { stores: [{ id: "k", name: "", dest: at("kept") }], archive: { k: { every: "week", since: "2026-01-01T00:00:00.000Z" } }, drill: { days: 1, dir: at("drill"), time: "03:00", since: "2026-01-01T00:00:00.000Z" } }), card("gone", { source: at("not-there") }), card("server", { type: "postgres", via: "docker", container: "db", source: "", user: "x", password: SECRETS[0] }), card("cloud", { lock: LOCK, dest: "", drive: google })],
  state: { here: { status: "running", phase: "x", stoppedService: "fake service", message: "", startedAt: "2026-12-05T02:00:00.000Z", lastSuccess: "2026-12-04T02:00:10.000Z", lastSuccessStart: "2026-12-04T02:00:00.000Z", size: 5 } },
  logs: { here: [entry(4), entry(3)] }, acts: [], depots: [{ id: "depot", name: "Shared", dest: "", drive: s3 }], limits: { keep: 77 }, speed: { on: true, slots: [], rest: 5 }, archived: { here: { k: { files: [{ name: "a", made: "2026-11-01T00:00:00.000Z", at: "2026-11-01T00:00:00.000Z" }] } } }, depotsSplit: true, storesMoved: true, autoDrillsReset: true,
  notify: { language: "ko", chosen: true, mail: { on: true, user: "a@example.com", password: SECRETS[4], to: "a@example.com", host: "x" }, telegram: { on: true, token: SECRETS[5], chat: "1" }, webhook: { on: false, url: SECRETS[6] }, phone: { on: true, key: { project: "x", email: "x", privateKey: SECRETS[7] }, list: [{ id: "p", name: "Phone", token: "made-up-phone-key" }] } },
  pcs: { key: SECRETS[8], list: [] }, login: { open: true, key: SECRETS[9], members: [{ id: "m", name: "Old", salt: "s", hash: SECRETS[9], level: "admin", at: "" }] }, bosses: [{ id: "b", name: "B", secret: SECRETS[10] }], relay: { pc: "old-relay", key: SECRETS[11] },
};
for (const dir of ["old", "old/history", "new", "source", "places/here", "files"]) await mkdir(at(dir), { recursive: true });
await writeFile(at("source", "a.txt"), "a");
await writeFile(at("old", "backups.json"), JSON.stringify(old));
await writeFile(at("old", "history", "here.jsonl"), [1, 2, 3, 4].map((n) => JSON.stringify(entry(n))).join("\n") + "\n" + JSON.stringify({ ...entry(5), ok: false, message: `refused: ${SECRETS[2]}` }) + "\n");
await writeFile(at("old", "history", "activity.jsonl"), JSON.stringify({ id: "act", job: "here", name: "Card here", text: "x", tone: "did", at: "2026-12-04T00:00:00.000Z" }) + "\n");
const make = (data, file, password) => run(data, async (lib, { file, password }, load) => { const { bytes, name } = await lib("self-backup").makeSelf(password); load("node:fs").writeFileSync(file, bytes); return name; }, { file: at("files", file), password });

test("no password or connection is in the file, and nothing of this very PC", async () => {
  assert.match(await make("old", "plain.gz"), /^backup-dashboard-settings_.+_\d{8}-\d{6}\.json\.gz$/);
  await make("old", "locked.gz", "correct horse");
  for (const name of ["plain.gz", "locked.gz"]) {
    const text = gunzipSync(await readFile(at("files", name))).toString("utf8");
    for (const secret of SECRETS) assert.ok(!text.includes(secret), `${name}: ${secret}`);
    const { data, notify, lacks } = JSON.parse(unpack(await readFile(at("files", name))).body);
    for (const key of ["login", "pcs", "bosses", "relay", "acts", "self", "trash"]) assert.equal(data[key], undefined, key);
    assert.equal(notify.phone, undefined);
    assert.deepEqual(lacks.map((l) => l.what), ["비밀번호", "클라우드 백업 암호", "구글 드라이브 계정 연결", "와사비 연결", "메일 비밀번호", "텔레그램 봇 토큰", "웹훅 주소"].map((w, i) => (i === 3 ? lacks[3].what : w)));
    assert.deepEqual([data.state.here.status, data.state.here.stoppedService], ["ok", undefined]);
  }
  assert.match((await make("old", "short.gz", "short")).error, /8자 이상/);
});

const look = (data, file, password) => run(data, async (lib, { file, password }, load) => { const self = lib("self-backup"), its = await self.openFor(load("node:fs").readFileSync(file)); if (password) await self.unlockFor(its.token, password); return { its, look: await self.previewOf(its.token) }; }, { file: at("files", file), password });
const restore = (data, file, password) => run(data, async (lib, { file, password }, load) => { const self = lib("self-backup"), its = await self.openFor(load("node:fs").readFileSync(file)); if (password) await self.unlockFor(its.token, password); const done = await self.restoreSelf(its.token); return { done, data: await lib("store").read(), view: await lib("self-keep").selfView() }; }, { file: at("files", file), password });

test("a broken, strange or newer file is refused", async () => {
  const file = unpack(await readFile(at("files", "plain.gz"))), put = (name, its) => writeFile(at("files", name), gzipSync(JSON.stringify(its)));
  await put("changed.gz", { ...file, body: file.body.replace("Card here", "Card Here") });
  await put("newer.gz", { ...file, format: 9 });
  await put("other.gz", { hello: 1 });
  await writeFile(at("files", "no.gz"), "no");
  const body = JSON.parse(file.body), { createHash } = await import("node:crypto");
  body.data.jobs[0].id = "../../evil";
  const text = JSON.stringify(body);
  await put("path.gz", { ...file, body: text, sum: createHash("sha256").update(text).digest("hex") });
  for (const name of ["changed.gz", "other.gz", "no.gz", "path.gz"]) assert.match((await look("new", name)).error, /손상된 파일/, name);
  assert.match((await look("new", "newer.gz")).error, /더 새 버전/);
  assert.match((await look("new", "locked.gz", "wrong password")).error, /암호가 맞지 않음/);
  assert.match((await look("new", "plain.gz", "wrong password")).error, /비밀번호가 들어 있지 않은/);
});

test("what would change is told before anything is, with what is not on this PC", async () => {
  const before = await readFile(at("new", "backups.json"), "utf8").catch(() => ""), { its, look: view } = await look("new", "plain.gz"), by = Object.fromEntries(view.cards.map((c) => [c.id, c]));
  assert.deepEqual([its.own, its.locked, view.unlocked, view.runs], [false, false, false, 5]);
  assert.deepEqual(view.cards.map((c) => c.change), ["new", "new", "new", "new"]);
  assert.deepEqual([by.here.good, by.gone.good, by.server.good, by.cloud.good], [true, false, false, false]);
  assert.equal(by.gone.seen.find((s) => s.state === "bad").text, "폴더 없음");
  assert.equal(view.lacks.length, 7);
  assert.equal(by.cloud.seen.find((s) => s.what === "클라우드 백업 암호").text, "다시 입력 필요");
  assert.deepEqual(JSON.parse(await readFile(at("new", "backups.json"), "utf8")).jobs, JSON.parse(before || '{"jobs":[]}').jobs);
  const open = (await look("new", "locked.gz", "correct horse")).look;
  assert.deepEqual([open.unlocked, open.lacks.length, open.cards.find((c) => c.id === "cloud").good], [true, 0, true]);
});

test("the cards come back, and do nothing by themselves until they were looked at", async () => {
  await writeFile(at("new", "backups.json"), JSON.stringify({ jobs: [card("mine", { enabled: false })], state: {}, acts: [], login: { open: false, key: "new-key", members: [] }, pcs: { key: "new-pc", list: [] }, relay: { pc: "new-relay" }, notify: { phone: { on: true, key: {}, list: [{ id: "new-phone" }] } } }));
  const { done, data, view } = await restore("new", "plain.gz");
  assert.deepEqual(done, { cards: 4, same: 0 });
  assert.deepEqual(data.jobs.map((j) => [j.id, j.returned, j.enabled]), [["mine", undefined, false], ["here", true, true], ["gone", true, true], ["server", true, true], ["cloud", true, true]]);
  assert.deepEqual([data.login.key, data.pcs.key, data.relay.pc, data.notify.phone.list[0].id, data.notify.mail.on, data.notify.telegram.on, data.limits.keep, data.speed.rest, data.archived.here.k.files.length], ["new-key", "new-pc", "new-relay", "new-phone", false, false, 77, 5, 1]);
  assert.deepEqual([view.restored.other, view.restored.waiting.length, view.restored.lacks.length, view.before.length], [true, 4, 7, 1]);
  assert.equal((await readdir(at("new", "before-restore"))).length, 2);
  assert.equal(JSON.parse(await readFile(at("new", "before-restore", (await readdir(at("new", "before-restore"))).find((n) => n.endsWith("backups.json"))), "utf8")).jobs[0].id, "mine");
  const still = await run("new", async (lib) => {
    lib("../server/jobs.controller");
    const { read } = lib("store"), { nextTime, nextDrill } = lib("schedule"), d = await read(), job = d.jobs.find((j) => j.id === "here"), { start } = lib("engine");
    return { kept: [lib("archive").archiveAt(d), lib("archive").archiveAt({ ...d, jobs: [{ ...job, returned: undefined }] }) !== null], next: nextTime(job, d.state.here), drill: nextDrill(job, d.state.here), start: await start("here", true).catch((e) => e.message), history: (await lib("store").readHistory("here")).length };
  });
  assert.deepEqual(still, { kept: [null, true], next: null, drill: null, start: "되살린 카드 확인 필요", history: 5 });
});

test("only what is right here is switched on, and only when the old PC is off", async () => {
  await writeFile(at("places", "here", "backup-dashboard.json"), JSON.stringify({ jobId: "here", type: "folder", source: at("source"), snapshots: ["2026-12-04_020000", "2099-01-01_020000"] }));
  for (const name of ["2026-12-04_020000", "2099-01-01_020000"]) await mkdir(at("places", "here", name), { recursive: true });
  const ready = (ids, off) => run("new", async (lib, { ids, off }) => { const self = lib("self-backup"), checks = await self.checkReturned(ids), done = await self.readyReturned(ids, off).catch((e) => e.message); return { checks, done, jobs: (await lib("store").read()).jobs.map((j) => [j.id, !!j.returned]) }; }, { ids, off });
  const no = await ready(["here"], false);
  assert.match(no.done, /예전 PC의 대시보드를 껐는지/);
  assert.match(no.checks[0].seen.find((s) => s.at === at("places", "here")).text, /예전 PC가 나중에 만든 백업 1개/);
  const yes = await ready(undefined, true);
  assert.deepEqual(yes.done, { on: 1, left: 3 });
  assert.deepEqual(yes.jobs, [["mine", false], ["here", false], ["gone", true], ["server", true], ["cloud", true]]);
  const on = await run("new", async (lib) => { const d = await lib("store").read(), job = d.jobs.find((j) => j.id === "here"); return lib("schedule").nextTime(job, d.state.here) > 0; });
  assert.equal(on, true);
});

test("put in once more, unchanged cards stay as they are, and newer records here win", async () => {
  const { done, data } = await restore("new", "locked.gz", "correct horse");
  assert.equal(data.jobs.length, 5);
  assert.equal(data.jobs.find((j) => j.id === "here").returned, undefined);
  assert.equal(data.jobs.find((j) => j.id === "server").password, SECRETS[0]);
  assert.equal(data.notify.mail.password, SECRETS[4]);
  assert.deepEqual(data.jobs.find((j) => j.id === "cloud").lock, LOCK);
  assert.equal(done.cards + done.same, 4);
  // Without passwords in the file, those that are here are kept for the same thing.
  const again = await restore("new", "plain.gz");
  assert.deepEqual([again.done.cards, again.data.jobs.find((j) => j.id === "cloud").drive.refreshToken, again.data.depots[0].drive.s3.secretKey, again.view.restored.lacks.length, again.data.jobs.find((j) => j.id === "cloud").lock], [0, SECRETS[2], SECRETS[3], 0, LOCK]);
  const acts = (await readFile(at("new", "history", "activity.jsonl"), "utf8")).trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(acts.filter((a) => a.id === "act").length, 1);
  assert.equal(new Set(acts.map((a) => a.id)).size, acts.length);
  assert.equal((await readFile(at("new", "history", "here.jsonl"), "utf8")).trim().split("\n").length, 5);
});

test("one every day into a folder, and only its own old ones are deleted", async () => {
  await mkdir(at("kept"));
  await writeFile(at("kept", "other.json.gz"), "not ours");
  const view = await run("old", async (lib, dir, load) => {
    const keep = lib("self-keep"), { update } = lib("store");
    await keep.setKeep(true, dir);
    await update((d) => { d.self.keep.names = [...d.self.keep.names, ...Array.from({ length: 10 }, (_, i) => `old-${i}.json.gz`)]; });
    for (let i = 0; i < 10; i++) load("node:fs").writeFileSync(`${dir}/old-${i}.json.gz`, "");
    await new Promise((done) => setTimeout(done, 1100));
    await keep.keepNow();
    const good = await keep.selfView();
    const bad = await keep.setKeep(true, process.env.BACKUP_DATA_DIR + "/x").catch((e) => e.message);
    return { good, bad };
  }, at("kept"));
  const names = await readdir(at("kept"));
  assert.ok(names.includes("other.json.gz"));
  assert.equal(names.length, 11);
  assert.deepEqual([view.good.keep.on, view.good.keep.many, view.good.keep.fault, view.good.keep.same], [true, 10, undefined, true]);
  assert.match(view.bad, /데이터 폴더 안/);
  assert.ok(existsSync(at("kept", view.good.keep.name)));
});
