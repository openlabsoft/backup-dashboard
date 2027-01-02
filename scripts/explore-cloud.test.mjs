// Run after build with node --test scripts/explore-cloud.test.mjs. Only made-up files, in clouds that this test plays itself.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import yazl from "yazl";

const names = [0, 1].map((i) => `Sample-20261230-10000${i}.zip`), FOLDER = "application/vnd.google-apps.folder", DAY = 864e5;
const address = (id) => `https://drive.google.com/drive/folders/${id}`;

// ---- Google Drive, by ids, and Amazon S3, by names ----
const drive = new Map(), bucket = new Map(), asked = [], content = new Map();
const put = (id, parent, name, more = {}) => drive.set(id, { id, name, parents: [parent], mimeType: "application/zip", createdTime: "2026-12-30T10:00:00Z", modifiedTime: "2026-12-30T10:00:00Z", size: "3", ...more });
const dir = (id, parent, name) => put(id, parent, name, { mimeType: FOLDER, size: undefined });
const text = (req) => new Promise((done) => { let all = ""; req.on("data", (d) => { all += d; }).on("end", () => done(all)); });
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x"), at = decodeURIComponent(url.pathname), q = url.searchParams, body = await text(req);
  const json = (value, status = 200) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(value)); };
  asked.push(`${req.method} ${at}`);
  if (at.endsWith("/token")) return json({ access_token: "made-up", expires_in: 3600 });
  if (at.endsWith("/about")) return json({ storageQuota: { limit: "1000", usage: "400" }, user: { emailAddress: "somebody@example.com" } });
  if (at === "/drive/v3/files" && req.method === "POST") { const { name, parents: [parent] } = JSON.parse(body); dir("made", parent, name); return json({ id: "made" }); }
  if (at === "/drive/v3/drives") return json({ drives: [{ id: "team", name: "Team" }] });
  if (at === "/drive/v3/files/root") return json({ id: "account", name: "My Drive", mimeType: FOLDER });
  if (at === "/drive/v3/files") {
    const ask = q.get("q"), within = /'([^']+)' in parents/.exec(ask)?.[1], parent = within === "root" ? "account" : within, tag = /key='([^']+)' and value='([^']+)'/.exec(ask);
    if (ask.includes("sharedWithMe")) return json({ files: [drive.get("given")] });
    return json({ files: [...drive.values()].filter((f) => (!parent || f.parents?.[0] === parent) && (!tag || f.appProperties?.[tag[1]] === tag[2])) });
  }
  if (q.get("alt") === "media") { const from = Number(/bytes=(\d+)-/.exec(req.headers.range ?? "")?.[1] ?? 0), some = content.get(at.split("/").at(-1)).subarray(from); res.writeHead(from ? 206 : 200, { "content-length": some.length }); return res.end(some); }
  if (at.startsWith("/drive/v3/files/")) { const one = drive.get(at.split("/").at(-1)); return one ? json(one) : json({}, 404); }
  if (at === "/2/files/list_folder") {
    const { path } = JSON.parse(body);
    return path === "/box" ? json({ entries: [{ ".tag": "folder", name: "In" }, { ".tag": "file", name: "a.txt", size: 2, server_modified: "2026-12-30T10:00:00Z" }], cursor: "", has_more: false }) : json({ error_summary: "path/not_found/.." }, 409);
  }
  if (at === "/v1.0/me/drive/root:/one:/children") return json({ value: [{ id: "1", name: "In", size: 9, folder: { childCount: 1 } }, { id: "2", name: "a.txt", size: 2, file: {}, lastModifiedDateTime: "2026-12-30T10:00:00Z" }] });
  if (at === "/v1.0/me/drive/root:/one/a.txt") return json({ id: "2", webUrl: "https://onedrive.live.com/?id=made-up" });
  if (at === "/acc/con") { res.writeHead(200); return res.end("<R><Blobs><BlobPrefix><Name>az/In/</Name></BlobPrefix><Blob><Name>az/a.txt</Name><Properties><Last-Modified>Wed, 30 Dec 2026 10:00:00 GMT</Last-Modified><Content-Length>2</Content-Length></Properties></Blob></Blobs><NextMarker></NextMarker></R>"); }
  // S3: /<bucket> lists, /<bucket>/<key> is a file
  const key = at.split("/").slice(2).join("/");
  if (key && req.method === "PUT") { bucket.set(key, body); res.writeHead(200, { etag: '"e"' }); return res.end(); }
  if (key) { const has = bucket.get(key); res.writeHead(has === undefined ? 404 : 200, { etag: '"e"' }); return res.end(has ?? "<Error><Code>NoSuchKey</Code></Error>"); }
  const prefix = q.get("prefix") ?? "", most = 2, after = q.get("marker") ?? "", all = new Map(); // two at a time
  for (const k of [...bucket.keys()].sort()) { if (!k.startsWith(prefix)) continue; const cut = q.get("delimiter") ? k.indexOf("/", prefix.length) : -1; all.set(cut < 0 ? k : k.slice(0, cut + 1), cut >= 0); }
  const left = [...all].filter(([k]) => k > after), page = left.slice(0, most);
  res.writeHead(200);
  res.end(`<R><EncodingType>url</EncodingType><IsTruncated>${left.length > most}</IsTruncated>${page.map(([k, folder]) => (folder ? `<CommonPrefixes><Prefix>${encodeURIComponent(k)}</Prefix></CommonPrefixes>` : `<Contents><Key>${encodeURIComponent(k)}</Key><Size>${bucket.get(k).length}</Size><ETag>"e"</ETag><LastModified>2026-12-30T10:00:00Z</LastModified></Contents>`)).join("")}</R>`);
});

test("the explorer shows the clouds as it shows a PC, with the whole accounts to look at", async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "fake-explore-cloud-")));
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { server.closeAllConnections(); server.close(); return rm(root, { recursive: true, force: true }); });
  const at = `http://127.0.0.1:${server.address().port}`;
  Object.assign(process.env, { BACKUP_DATA_DIR: join(root, "data"), PORT: "3999", BACKUP_GOOGLE_ENDPOINT: at, BACKUP_S3_ENDPOINT: at, BACKUP_DROPBOX_ENDPOINT: at, BACKUP_ONEDRIVE_ENDPOINT: at, BACKUP_AZURE_ENDPOINT: at });
  const require = createRequire(import.meta.url), lib = (name) => require("../dist/lib/" + name + ".js");
  const google = (id) => ({ clientId: "x.apps.googleusercontent.com", clientSecret: "x", refreshToken: "x", scope: "https://www.googleapis.com/auth/drive", folder: address(id) });
  const s3 = (prefix) => ({ clientId: "", s3: { kind: "wasabi", region: "eu", bucket: "fake", prefix, accessKey: "x", secretKey: "x" }, folder: `fake/${prefix}` });

  // Google: a shared store for backups with the folder of the card, two files of one name there, and another folder of the account beside it.
  dir("top", "account", "Backups"); dir("card-folder", "top", "Sample"); dir("other", "top", "Photos"); dir("private", "account", "Private");
  const mine = (set, part, parts) => ({ sha256Checksum: "s", appProperties: { backupDashboard: "card", set, part: String(part), parts: String(parts), sha256: "s", done: "yes" } });
  put("g0", "card-folder", names[0], mine("a", 1, 1)); put("g0-other", "card-folder", names[0]);
  put("g1-1", "card-folder", `${names[1]}.001`, mine("b", 1, 2)); put("g1-2", "card-folder", `${names[1]}.002`, mine("b", 2, 2));
  dir("given", "", "Given"); delete drive.get("given").parents; put("gift", "given", "gift.txt"); put("team", "", "Drive", { mimeType: FOLDER, driveId: "team", parents: undefined }); put("plan", "team", "plan.txt", { driveId: "team" });
  put("photo", "other", "photo.jpg"); put("secret", "private", "secret.txt");
  // S3: a store for copies, with one that was brought.
  bucket.set("keep/Sample/" + names[0], "abc"); bucket.set("keep/note.txt", "mine"); bucket.set("keep/Sample/more/x.txt", "x"); bucket.set("elsewhere/secret.txt", "no");
  bucket.set("keep/.backup-dashboard/none/none.json", "{}");
  bucket.set("keep/Sample/.backup-dashboard/g/set.json", JSON.stringify({ v: 1, set: "set", name: names[0], at: "2026-12-30T10:00:00Z", done: true, sync: false, folder: false, files: { "": [3, "s", "e"] } }));

  const log = names.map((message, i) => ({ message, ok: true, at: new Date(Date.now() - (5 - i) * DAY).toISOString(), size: 3, durationMs: 1000, names: { first: message, far: message } }));
  const dest = join(root, "one"), source = join(root, "source");
  for (const d of [dest, source, join(root, "data", "history")]) await mkdir(d, { recursive: true });
  const job = { id: "card", name: "Sample", source, dest, type: "folder", method: "zip", keep: 12, enabled: false, more: [{ id: "far", dest: "", drive: google("card-folder"), depot: { id: "gd", sub: "Sample" } }] };
  await writeFile(join(root, "data", "history", "card.jsonl"), log.map((e) => JSON.stringify(e) + "\n").join(""));
  await writeFile(join(root, "data", "backups.json"), JSON.stringify({ depotsSplit: true, jobs: [job], state: {}, logs: { card: log.toReversed() },
    depots: [{ id: "gd", name: "Drive", dest: "", drive: google("top") }, { id: "keep", name: "Keep", dest: "", copy: true, drive: s3("keep") }], cardClouds: [{ id: "link", owner: "card", key: "k", position: 0, link: "keep", name: "", dest: "", tail: { id: "keep", sub: "Sample" } }],
    guests: [{ id: "g", root: "cloud wasabi|x|eu|fake|keep", sub: "Sample", set: "set", job: { id: "card", name: "Sample", type: "folder", pc: "This" }, name: names[0], folder: false, bytes: 3, made: "2026-12-30T10:00:00.000Z", came: "2026-12-31T10:00:00.000Z" }] }));
  const { roots, listOf, find, about, makeIn, lookAt, backupsUnder, shelfOf, setStore, stale } = lib("explore"), { near } = lib("bucket");
  const list = (path, more = {}, whole = true) => { stale(); return listOf({ path, ...more }, whole); }, line = (page, name) => page.entries.find((one) => one.name === name);
  const waitFor = async (work, ok) => { for (let i = 0; i < 40; i++) { const got = await work(); if (ok(got)) return got; await new Promise((done) => setTimeout(done, 100)); } assert.fail("waited too long"); };

  // What the lines of the card tell of the same folders: everything in them, and what cannot be reached is not known.
  {
    const { takes } = lib("takes"), data = await lib("store").read(), its = data.jobs[0];
    const sizes = await waitFor(() => takes(its, data, true), (all) => Object.values(all).every((one) => one.state !== "looks" && !one.again));
    assert.deepEqual([sizes.far, sizes["store keep"], sizes.first].map(({ state, files, bytes }) => ({ state, files, bytes })), [{ state: "done", files: 4, bytes: 12 }, { state: "done", files: 5, bytes: [...bucket].reduce((n, [k, v]) => (k.startsWith("keep/") ? n + v.length : n), 0) }, { state: "done", files: 0, bytes: 0 }]);
    // By the records: the one in "far" that is none, and the rest.
    assert.deepEqual([sizes.far.backups, sizes.far.mine, sizes.far.ours, sizes.far.others], [{ files: 3, bytes: 9 }, { files: 3, bytes: 9 }, { files: 0, bytes: 0 }, { files: 1, bytes: 3 }]);
    { const { files, bytes, backups, ours, others } = sizes["store keep"]; assert.deepEqual([files, bytes], [backups.files + ours.files + others.files, backups.bytes + ours.bytes + others.bytes]); assert.deepEqual([backups, others], [{ files: 1, bytes: 3 }, { files: 2, bytes: 5 }]); }
    const lost = { ...its, id: "lost", more: [{ id: "far", dest: "", drive: google("nowhere") }, { id: "off", dest: "", drive: { ...google("top"), refreshToken: "" } }] };
    const other = await waitFor(() => takes(lost, data, true), (all) => all.far.state !== "looks");
    assert.equal(other.off.state, "unknown");
  }

  // The start: both stores, and a line for each account.
  const start = await waitFor(() => { stale(); return roots(true); }, (r) => r.stores.find((s) => s.id === "gd")?.used === 9 || r.stores.find((s) => s.id === "gd")?.used === 12);
  assert.deepEqual(start.stores.filter((s) => s.cloud).map(({ path, role, shared, cloud, no }) => [path, role, shared, cloud.kind, no]), [["cloud:gd", "backup", true, "google", undefined], ["cloud:keep", "permanent", true, "wasabi", undefined]]);
  const clouds = start.drives.filter((d) => d.cloud), [mail, box] = clouds.map((d) => d.path);
  assert.deepEqual(clouds.map((d) => [/^cloud:@[\w-]+$/.test(d.path), d.name, d.label, d.same]), [[true, "구글 드라이브", undefined, "google somebody@example.com"], [true, "와사비", "fake", `cloud ${box.slice(7)}`]]);
  assert.deepEqual(start.stores.filter((s) => s.cloud).map((s) => [s.top, s.sub]), [[mail, "top"], [box, "keep/"]]);
  assert.equal(start.stores.find((s) => s.id === "keep").used, 3);

  // Google: what is there, whatever it is; a backup in parts is one line.
  let page = await list("cloud:gd");
  assert.deepEqual([page.name, page.up, page.entries.map((one) => [one.name, one.folder]), page.drop, page.into, page.make], ["Drive", mail, [["Photos", true], ["Sample", true]], "영구 저장소에만 놓을 수 있음", "이미 저장소", ""]);
  const home = line(page, "Sample").path, photos = line(page, "Photos");
  assert.deepEqual([photos.inside, photos.no.move, line(page, "Sample").cards.map((c) => c.id)], [{ backups: 0, others: 1 }, "백업 파일이 아닌 것 1개 있음", ["card"]]);
  page = await list(home);
  assert.deepEqual([page.way.map((w) => w.name), page.up, page.total], [["somebody@example.com", "Drive", "Sample"], "cloud:gd", 3]);
  const same = page.entries.filter((one) => one.name === names[0]);
  assert.deepEqual([same.map((one) => !!one.file).sort(), same.find((one) => !one.file).no.copy], [[false, true], "백업 파일이 아니라 보기만 가능"]);
  assert.deepEqual([line(page, names[1]).file.parts, line(page, names[1]).bytes, line(page, names[1]).file.nth, line(page, names[1]).at], [2, 6, 1, log[1].at]);
  assert.deepEqual((await list("cloud:gd", { eggs: true })).entries.map((one) => one.name), ["Photos", "Sample", names[1], names[0]]);
  assert.deepEqual((await list("cloud:gd", { word: "PHOTO", deep: true })).entries.map((one) => one.name), ["Photos", "photo.jpg"]);
  // No id opens what lies outside, and no way of names does.
  for (const path of ["cloud:gd|private", "cloud:gd|secret", "cloud:gd|../x", "cloud:none", "cloud:keep|../elsewhere/"]) await assert.rejects(list(path), /밖은 볼 수 없음|없음|없는 저장 위치/);
  assert.ok(!(await list("cloud:keep")).entries.some((one) => /secret|elsewhere/.test(one.name)));
  // The whole account: everything can be seen, and only the stores are more than that.
  const LOOK = "저장소 밖은 보기만 가능", onlyLook = (one) => Object.values(one.no).every((why) => why === LOOK) && !one.file && (!one.folder || one.drop === LOOK);
  {
    page = await list(mail);
    assert.deepEqual([page.name, page.up, page.store, page.cloud.kind, page.make, page.drop, page.note], ["somebody@example.com", null, undefined, "google", LOOK, LOOK, undefined]);
    assert.deepEqual(page.entries.map((one) => [one.name, one.path, one.store?.name]).sort(), [["공유 드라이브", `${mail}|~drives`, undefined], ["공유 문서함", `${mail}|~shared`, undefined], ["Backups", "cloud:gd", "Drive"], ["Private", `${mail}|private`, undefined]].sort());
    assert.ok(page.entries.filter((one) => !one.store).every(onlyLook));
    page = await list(line(page, "Private").path);
    assert.deepEqual([page.way.map((w) => w.name), page.up, page.entries.map((one) => one.name), onlyLook(page.entries[0])], [["somebody@example.com", "Private"], mail, ["secret.txt"], true]);
    for (const [top, name, inner] of [["~shared", "Given", "gift.txt"], ["~drives", "Team", "plan.txt"]]) {
      const its = line(await list(`${mail}|${top}`), name), below = await list(its.path);
      assert.deepEqual([below.up, below.way.at(-1).name, below.entries.map((one) => one.name), onlyLook(below.entries[0])], [`${mail}|${top}`, name, [inner], true]);
    }
    // What lies in a store is shown with what the store knows of it, whichever way it was come to.
    assert.deepEqual([(await list(`${mail}|card-folder`)).path, (await list(`${mail}|top`)).path, (await list(`${box}|keep/Sample/`)).path], [home, "cloud:gd", "cloud:keep|Sample/"]);
    assert.deepEqual((await list(mail, { word: "s", deep: true })).entries.map((one) => [one.name, one.path.startsWith("cloud:gd")]).sort(), [["Backups", true], ["Photos", true], ["Sample", true], ["secret.txt", false], [names[0], true], [names[0], true], [names[1], true]].sort());
    page = await list(box);
    assert.deepEqual([page.entries.map((one) => [one.name, one.path]), page.note], [[["elsewhere", `${box}|elsewhere/`], ["keep", "cloud:keep"]], "연결한 버킷부터 표시"]);
    assert.ok(onlyLook((await list(`${box}|elsewhere/`)).entries[0]));
    assert.deepEqual((await list("cloud:keep")).way.map((w) => w.path), [box, "cloud:keep"]);
    for (const path of ["cloud:@none", `${mail}|../x`, `${mail}|nothing`, `${box}|../x/`, `${box}|nothing/`]) await assert.rejects(list(path), /없음|없는/);
    // Nothing is made, put, or set there.
    const { checkAll, carryAll, rename } = lib("explore-moves"), secret = `${mail}|secret`;
    for (const work of [() => makeIn({ path: mail, name: "x" }), () => makeIn({ path: `${box}|elsewhere/`, name: "x" }), () => rename({ path: `${mail}|private`, name: "x" }), () => carryAll({ paths: [home], to: mail, move: false }, true)]) await assert.rejects(work, /저장소 밖은|폴더째/);
    await assert.rejects(setStore({ path: `${mail}|private`, role: "permanent", name: "x", shared: true }), /설정에서만/);
    const { goal, items, folders } = await checkAll({ paths: [secret, `${mail}|private`], to: mail });
    assert.deepEqual([goal.no, onlyLook(items[0].entry), Object.values(folders[0].no).every((why) => why === LOOK), await shelfOf(secret)], [LOOK, true, true, undefined]);
    // Who may look only at the stores sees only them.
    assert.deepEqual((await list(mail, {}, false)).entries.map((one) => one.path), ["cloud:gd"]);
    assert.deepEqual((await list("cloud:gd", {}, false)).way.map((w) => w.path), ["cloud:gd"]);
    const { linksOf } = lib("explore");
    for (const work of [() => list(secret, {}, false), () => list(`${mail}|private`, {}, false), () => about({ path: secret }, false), () => linksOf({ paths: [secret] }, false)]) await assert.rejects(work, /권한 없음/);
    assert.deepEqual((await linksOf({ paths: [mail, secret, `${mail}|~shared`] }, true)).texts, ["https://drive.google.com/drive/my-drive", "https://drive.google.com/file/d/secret/view", "https://drive.google.com/drive/shared-with-me"]);
    assert.deepEqual([(await about({ path: `${mail}|private` }, true)).files, (await about({ path: secret }, true)).entry.name], [1, "secret.txt"]);
  }
  // For the phone the stores are as for the page, and the rest can only be looked at.
  {
    const { explorePeer } = lib("relay-explore"), phone = async (body) => { const { result, why } = await explorePeer({ ...body, acts: true }, "x", "Phone", () => true); assert.equal(why, undefined); return result; };
    const { data } = await phone({ ask: "list", path: home }), egg = line(data, names[1]), plainly = await list(home);
    assert.deepEqual([data.make, data.entries.map((e) => e.no)], [plainly.make, plainly.entries.map((e) => e.no)]);
    assert.deepEqual((await phone({ ask: "about", path: egg.path })).data.entry.no, egg.no);
    const all = (await phone({ ask: "list", path: mail })).data;
    assert.deepEqual([all.make, all.drop, all.entries.filter((one) => !one.store).every((one) => onlyLook(one) && one.id), Object.values(line(all, "Backups").no).includes(LOOK)], [LOOK, LOOK, true, false]);
    for (const body of [{ act: "folder", path: mail, name: "x" }, { act: "rename", path: `${mail}|private`, name: "x" }]) assert.match((await explorePeer(body, "x", "Phone", () => true)).why, /저장소 밖은/);
    assert.equal((await phone({ act: "inspect", ids: [egg.id], to: mail })).goal.no, LOOK);
    const few = await explorePeer({ ask: "list", path: mail }, "x", "Phone", () => true);
    assert.deepEqual(few.result.data.entries.map((one) => one.path), ["cloud:gd"]);
    assert.match((await explorePeer({ ask: "list", path: `${mail}|private` }, "x", "Phone", () => true)).why, /권한 없음/);
    const { items, goal } = await phone({ act: "inspect", ids: [egg.id], to: "cloud:keep" });
    assert.deepEqual([items.map((i) => i.entry.no), goal.no], [[egg.no], ""]);
  }

  // S3: the same.
  page = await list("cloud:keep");
  assert.deepEqual([page.entries.map((one) => one.name), page.drop, line(page, "note.txt").at], [[".backup-dashboard", "Sample", "note.txt"], "", "2026-12-30T10:00:00Z"]);
  const shelf = line(page, "Sample");
  assert.deepEqual([shelf.cards?.map((c) => c.id), shelf.inside.backups], [["card"], 1]);
  page = await list(shelf.path, {}, false);
  assert.deepEqual([line(page, names[0]).file.place, line(page, names[0]).no.rename !== undefined, page.make, page.store.cloud.kind], ["guest g", true, "권한 없음", "wasabi"]);
  await assert.rejects(list("cloud:keep|Nothing/"), /폴더가 없음/);

  // To a file or a folder of a card, by every name of the place.
  for (const place of ["far", "gd"]) assert.deepEqual([(await find({ job: "card", place }, true)).path, (await find({ job: "card", place, name: names[1] }, true)).entry.file.place], [home, "far"]);
  for (const place of ["keep", "store keep", "store link", "k"]) assert.deepEqual([(await find({ job: "card", place }, true)).path, (await find({ job: "card", place, name: names[0] }, true)).entry.file.place], [shelf.path, "guest g"]);
  assert.equal((await find({ job: "of another PC", place: "keep" }, true)).path, "cloud:keep");

  // For moving.
  assert.equal((await lookAt(line(page, names[0]).path)).file.guest, "This");
  const under = await backupsUnder(home);
  assert.deepEqual([under.files.map((one) => one.name).sort(), under.others], [names, 1]);
  const { drive: of, ...rest } = await shelfOf(shelf.path);
  assert.deepEqual([rest, !!of.s3], [{ role: "permanent", root: "cloud:keep", sub: "Sample", no: "", depot: "keep" }, true]);
  assert.equal((await shelfOf(home)).address, address("card-folder"));
  const its = await about({ path: "cloud:gd" }, true);
  assert.deepEqual([its.files, its.folders, its.bytes, its.drive.name], [5, 2, 15, "구글 드라이브"]);

  // A new folder; and no store in a store.
  assert.deepEqual(await makeIn({ path: "cloud:gd", name: "New" }), { path: "cloud:gd|made", name: "New" });
  assert.deepEqual(await makeIn({ path: "cloud:keep", name: "New" }), { path: "cloud:keep|New/", name: "New" });
  await assert.rejects(makeIn({ path: "cloud:keep", name: "new" }), /같은 이름이 이미 있음/);
  assert.equal((await list("cloud:keep|New/")).total, 0);
  await assert.rejects(setStore({ path: home, role: "permanent", name: "x", shared: true }), /이미 저장소/);

  // The others tell one folder in their own way.
  const of3 = (kind, more) => ({ kind, region: "", bucket: "", prefix: "", accessKey: "x", secretKey: "x", ...more }), told = [{ name: "In", folder: true, size: null }, { name: "a.txt", folder: false, size: 2 }];
  for (const [one, prefix] of [[of3("dropbox"), "box/"], [of3("onedrive"), "one/"], [of3("azure", { bucket: "con", accessKey: "acc" }), "az/"]]) assert.deepEqual((await near(one, prefix)).map(({ name, folder, size }) => ({ name, folder, size })), told);
  // The addresses for a browser, without a word to the cloud that would share something.
  {
    const { linksOf } = lib("explore"), { webLink } = lib("cloud-link"), { oneLink } = lib("onedrive"), links = async (...paths) => (await linksOf({ paths }, false)).texts, before = asked.length;
    page = await list(home);
    assert.deepEqual(await links("cloud:gd", home, same.find((one) => one.file).path, line(page, names[1]).path), [address("top"), address("card-folder"), "https://drive.google.com/file/d/g0/view", "https://drive.google.com/file/d/g1-1/view"]);
    await assert.rejects(links("cloud:gd|secret"), /밖은 볼 수 없음|없음/);
    await assert.rejects(links(shelf.path), /URL을 알 수 없음/);
    await assert.rejects(links(source), /권한 없음/);
    assert.deepEqual((await linksOf({ paths: [source, dest] }, true)).texts, [source, dest]);
    const s3 = { kind: "aws", region: "eu-west-1", bucket: "b" }, box = { kind: "dropbox" };
    assert.deepEqual([webLink(s3, "", false), webLink(s3, "a b/c/", false), webLink(s3, "a b/c&d.zip", true)], ["https://eu-west-1.console.aws.amazon.com/s3/buckets/b?region=eu-west-1", "https://eu-west-1.console.aws.amazon.com/s3/buckets/b?region=eu-west-1&prefix=a%20b%2Fc%2F", "https://eu-west-1.console.aws.amazon.com/s3/object/b?region=eu-west-1&prefix=a%20b%2Fc%26d.zip"]);
    assert.deepEqual([webLink(box, "", false), webLink(box, "a b/c/", false), webLink(box, "a b/c&d.zip", true)], ["https://www.dropbox.com/home", "https://www.dropbox.com/home/a%20b/c", "https://www.dropbox.com/home/a%20b?preview=c%26d.zip"]);
    assert.equal(await oneLink(of3("onedrive"), "one/a.txt"), "https://onedrive.live.com/?id=made-up");
    assert.ok(asked.slice(before).every((one) => !/permission|sharing|createLink|PATCH|PUT|DELETE/i.test(one)));
  }
  assert.ok(!asked.some((one) => one.startsWith("DELETE")));

  let whole;
  // A zip there is opened like a folder: in one file or in parts, in a store and outside of them.
  {
    const { zipList, beginZip } = lib("explore-zip"), { freeTask } = lib("explore-free"), { inZip } = lib("explore-path"), zip = new yazl.ZipFile(), all = [], to = join(root, "out");
    zip.addBuffer(Buffer.from("x".repeat(500)), "a/first.txt", { compress: false });
    zip.addBuffer(Buffer.from("found"), "a/second.txt");
    zip.end();
    for await (const one of zip.outputStream) all.push(one);
    whole = Buffer.concat(all); const parts = { z1: whole.subarray(0, 300), z2: whole.subarray(300), zip: whole };
    for (const [id, its] of Object.entries(parts)) content.set(id, its);
    put("z1", "other", "cut.zip.001", { size: String(parts.z1.length) }); put("z2", "other", "cut.zip.002", { size: String(parts.z2.length) }); put("zip", "private", "whole.zip", { size: String(whole.length) });
    await mkdir(to);
    stale();
    for (const at of ["cloud:gd|z1", `${mail}|zip`]) {
      const its = await zipList({ path: inZip(at, "a") }, true);
      assert.deepEqual([its.entries.map((one) => [one.name, one.bytes]), !!its.store, its.up], [[["first.txt", 500], ["second.txt", 5]], at.startsWith("cloud:gd"), inZip(at)]);
      let task = await beginZip({ act: "copy", paths: [its.entries[1].path], to, over: true });
      while (!task.ended) { await new Promise((ok) => setTimeout(ok, 10)); task = freeTask(task); }
      assert.deepEqual([task.done, task.whys], [1, []]);
      assert.equal(await readFile(join(to, "second.txt"), "utf8"), "found");
    }
    await assert.rejects(zipList({ path: inZip(`${mail}|zip`) }, false), /./);
    assert.equal((await zipList({ path: inZip("cloud:gd|z1") }, false)).total, 1);
  }
  // Two backups are compared there by the lists alone: of a zip its end is read, of a folder no file at all.
  {
    const { compareTwo } = lib("explore-compare"), { update } = lib("store"), folders = ["Sample-20261230-110000", "Sample-20261230-120000"];
    const ask = async (old, now, whole = true) => { for (;;) { const got = await compareTwo({ old, now }, whole); if (got.lines) return got; } }, brief = ({ lines }) => lines.map(({ way, kind }) => [way, kind]);
    const zip = new yazl.ZipFile(), all = [];
    zip.addBuffer(Buffer.from("FOUND"), "a/second.txt"); zip.addBuffer(Buffer.from("x".repeat(500)), "a/first.txt", { compress: false }); zip.end();
    for await (const one of zip.outputStream) all.push(one);
    content.set("next", Buffer.concat(all)); put("next", "other", "next.zip", { size: String(content.get("next").length) });
    stale();
    assert.deepEqual(brief(await ask("cloud:gd|z1", "cloud:gd|next", false)), [["a/second.txt", "changed"]]);
    await assert.rejects(ask(`${mail}|zip`, "cloud:gd|next", false), /저장소/);
    bucket.set(`keep/Sample/${folders[0]}/a.txt`, "a"); bucket.set(`keep/Sample/${folders[0]}/in/b.txt`, "b"); bucket.set(`keep/Sample/${folders[1]}/a.txt`, "c"); bucket.set(`keep/Sample/${folders[1]}/in/b.txt`, "bb"); bucket.set(`keep/Sample/${folders[1]}/in/c.txt`, "c");
    await update((d) => { d.guests.push(...folders.map((name, i) => ({ ...d.guests[0], id: `f${i}`, set: `f${i}`, name, folder: true }))); });
    stale();
    const before = asked.length, its = await ask(`cloud:keep|Sample/${folders[0]}/`, `cloud:keep|Sample/${folders[1]}/`);
    assert.deepEqual([brief(its), its.sizes, its.sums.same.files], [[["in/b.txt", "changed"], ["in/c.txt", "added"]], true, 1]);
    assert.ok(asked.slice(before).every((one) => one === "GET /fake" || one === "GET /fake/"), asked.slice(before).join());
    // How many files there are, for the egg: of a folder, and of a zip.
    const { insideOf } = lib("explore-count");
    assert.deepEqual(await insideOf({ job: "card", place: "keep", name: folders[1] }, false), { files: 3, kinds: ["txt"] });
    const split = [whole.subarray(0, 300), whole.subarray(300)], was = ["g1-1", "g1-2"].map((id) => drive.get(id));
    for (const [n, its] of was.entries()) { content.set(its.id, split[n]); drive.set(its.id, { ...its, size: String(split[n].length) }); }
    stale();
    assert.deepEqual(await insideOf({ job: "card", place: "far", name: names[1] }, false), { files: 2, kinds: ["txt"] });
    // The list of its files, as the popup of an egg asks for it.
    const found = await find({ job: "card", place: "far", name: names[1] }, false), listed = await lib("explore-zip").zipList({ path: lib("explore-path").inZip(found.entry.path), sort: "name" }, false);
    assert.equal(listed.zip.files, 2);
    for (const its of was) drive.set(its.id, its);
    await assert.rejects(ask("cloud:keep|Sample/", `cloud:keep|Sample/${folders[1]}/`), /백업 파일만/);
  }
});
