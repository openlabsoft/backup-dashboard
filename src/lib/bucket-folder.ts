import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { always, commit, count as told, each, sleep } from "./cancel";
import { readable, type How, type Saved } from "./drive-folder";
import { hash } from "./gitea";
import { backups, Changed, copy, COPY_MOST, drop, list, markOf, note, place, putText, remove, removeOldInBucket, rootOf, sumOf, unlike, upload, type Backup } from "./bucket";
import { spared } from "./odd";
import { isPre } from "./pre";
import type { Job, StepId } from "./types";
import { walk } from "./zip";

const GONE = "지운 파일";

// The folder as it is, file by file. A backup that fails leaves nothing there; what one left that was cut off is used. What did not change since the newest one is copied inside the storage.
export async function saveFolderToBucket(job: Job, from: string, name: string, phase: (step: StepId) => Promise<void>, how: How = {}): Promise<Saved> {
  const mine: { b?: Backup } = {};
  try {
    return await save(job, from, name, phase, how, mine);
  } catch (e) {
    const { b } = mine;
    if (b && !b.sync) await always(() => drop(job, b)).catch((problem) => console.error("unfinished upload not removed", job.id, problem)); // or else it is done later
    throw e;
  }
}

async function save(given: Job, from: string, name: string, phase: (step: StepId) => Promise<void>, { skip = [], live = false, alive = () => false }: How, mine: { b?: Backup }): Promise<Saved> {
  const s3 = given.drive!.s3!;
  const sync = given.method === "sync"; // always the same folder
  await phase("drive");
  const sizes = new Map<string, number>(); // empty folders end with /: only those need something of their own there
  const parents = new Set<string>();
  for await (const e of walk(from, skip)) {
    const above = e.name.slice(0, e.name.lastIndexOf("/") + 1);
    if (above) { parents.add(above); sizes.delete(above); }
    if (e.folder) { if (!parents.has(`${e.name}/`)) sizes.set(`${e.name}/`, 0); }
    else {
      const { size } = await fs.stat(path.join(from, e.name)).catch((problem) => { if (live && problem.code === "ENOENT") return { size: -1 }; throw problem; });
      if (size >= 0) sizes.set(e.name, size); // or else gone since the list was made
    }
  }
  const total = [...sizes.values()].reduce((a, b) => a + b, 0);
  const job = await spared(given, total);

  const all = (await backups(job)).filter((b) => b.sync === sync);
  const into = all.findLast((b) => b.folder && (sync || (!b.done && isPre(b.name) === !!job.pre))); // the name stays
  for (const b of all) if (!b.done && b !== into) await drop(job, b);
  const b: Backup = { v: 1, set: into?.set ?? randomUUID(), name: into?.name ?? name, at: new Date().toISOString(), done: false, sync, folder: true, files: into?.files ?? {} };
  mine.b = b;
  await note(job, b);
  const base = place(job, b);

  await phase("diff");
  const before = sync ? undefined : all.findLast((one) => one.done && one.folder);
  const older = new Map(before ? (await list(s3, place(job, before))).map((f) => [f.key, f]) : []);
  const there = await list(s3, base);
  const files: Backup["files"] = {};
  const kept: Backup["files"] = {}; // no longer in the original, but to be left as it is
  const stale: string[] = [], away: { at: string; size: number }[] = [];
  const sums = new Map<string, string>(); // of the original, as far as it was read already
  const sumAt = async (at: string) => { if (!sums.has(at)) sums.set(at, await hash(path.join(from, at)).catch((e) => { throw readable(e, at); })); return sums.get(at)!; };
  let looked = 0;
  await each(there, async ({ key, size, etag }) => {
    told(looked++, there.length, "files");
    const at = key.slice(base.length);
    if (sizes.has(at)) {
      if (sizes.get(at) !== size) return;
      if (at.endsWith("/")) return void (files[at] = [0, "", etag]);
      if (markOf(s3)) {
        // It keeps a checksum of its own, which can be made of the original too.
        if (etag && etag === (await markOf(s3)!(path.join(from, at)).catch((e) => { throw readable(e, at); }))) files[at] = [size, await sumAt(at), etag];
        return;
      }
      const known = b.files[at]?.[2] === etag ? b.files[at][1] : await sumOf(s3, key);
      if (known && known === (await sumAt(at))) files[at] = [size, known, etag];
      return;
    }
    if (!sync || alive(at) || at.endsWith("/") || !at) stale.push(key);
    else if (job.gone === "keep") kept[at] = b.files[at]?.[2] === etag ? b.files[at] : [size, (await sumOf(s3, key)) ?? "", etag];
    else away.push({ at, size });
  });
  await each(stale, (key) => remove(s3, key));
  const bin = `${rootOf(s3)}${b.name}-${GONE}/`;
  const day = new Date().toLocaleDateString("sv-SE");
  let big = 0;
  await each(away, async ({ at, size }) => {
    if (job.gone !== "delete") {
      if (size > COPY_MOST) { big++; kept[at] = b.files[at] ?? [size, "", ""]; return; }
      await copy(s3, base + at, `${bin}${day}/${at}`);
    }
    await remove(s3, base + at);
  });

  const left = [...sizes].filter(([at]) => !files[at]);
  const bytes = left.reduce((sum, [, size]) => sum + size, 0);
  let count = 0, done = 0, sent = 0;
  // Many small files take long too, so both count.
  const tell = () => told(done, bytes || 1, "bytes", { share: (done / (bytes || 1) + count / (left.length || 1)) / 2, more: `파일 ${count.toLocaleString("ko-KR")}/${left.length.toLocaleString("ko-KR")}` });
  await phase("upload");
  tell();
  await each(left, async ([at, size]) => {
    const file = path.join(from, at);
    let seen = 0;
    const progress = (share: number) => { done += share * size - seen; seen = share * size; tell(); };
    if (at.endsWith("/")) files[at] = [0, "", await putText(s3, base + at, "")];
    else for (let tries = 3; ; tries--) {
      const now = live ? (await fs.stat(file).catch((e) => { throw readable(e, at); })).size : size;
      const sum = await sumAt(at);
      const old = before?.files[at];
      const same = old && old[0] === now && old[1] === sum && now <= COPY_MOST && older.get(place(job, before!) + at)?.etag === old[2];
      try {
        const etag = same ? await copy(s3, place(job, before!) + at, base + at) : await upload(s3, file, now, base + at, sum, progress);
        files[at] = [now, sum, etag];
        if (!same) sent++;
        break;
      } catch (e) {
        if (!(e instanceof Changed)) throw readable(e, at);
        // Somebody saved it meanwhile.
        if (!live || tries <= 1) throw new Error(`올리는 동안 내용이 계속 바뀌는 파일이 있음: ${at}`);
        sums.delete(at);
        await sleep(2000);
      }
    }
    count++;
    progress(1);
  });

  // Every one was compared as it arrived. This makes sure that all of them are there, and nothing else.
  await phase("finish");
  Object.assign(files, kept);
  let now = await list(s3, base);
  // Where folders are real, one can be left empty by what was taken out of it, and then the one around it.
  for (let left: typeof now; (left = now.filter((f) => f.key.endsWith("/") && !files[f.key.slice(base.length)])).length; now = await list(s3, base)) await each(left, (f) => remove(s3, f.key));
  if (now.length !== Object.keys(files).length || now.some((f) => { const known = files[f.key.slice(base.length)]; return !known || known[0] !== f.size || unlike(known[2], f.etag); })) throw new Error("올린 폴더가 원본과 다름");
  for (const f of now) files[f.key.slice(base.length)][2] ||= f.etag;
  Object.assign(b, { files, done: true, at: new Date().toISOString() });
  commit();
  await note(job, b);
  const result = { size: total, changed: sent, gone: away.length - big, set: b.set, name: b.name };
  if (!sync) return { ...(await removeOldInBucket(job, b.set, phase)), ...result };

  // What was deleted long enough ago goes for good. The backup itself is complete already.
  const said = big ? [`5GB보다 큰 지운 파일 ${big}개는 옮길 수 없어 그대로 둠`] : [];
  if (job.gone !== "delete" && job.gone !== "keep") {
    const until = new Date(Date.now() - (job.goneDays || 30) * 864e5).toLocaleDateString("sv-SE");
    try {
      for (const { key } of await list(s3, bin)) if (/^\d{4}-\d\d-\d\d$/.test(key.slice(bin.length).split("/")[0]) && key.slice(bin.length).split("/")[0] < until) await remove(s3, key);
    } catch (e) {
      console.error("deleted files not tidied up", e);
      said.push("오래된 지운 파일은 정리하지 못함");
    }
  }
  return { note: said.join(". "), count: 1, ...result };
}
