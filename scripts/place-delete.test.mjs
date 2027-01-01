// Run after build. All locations and the settings live under one temporary test directory.
import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";

test("a backup deleted at one place leaves the list of that place only", async (t) => {
  const root = await mkdtemp(join(import.meta.dirname, "fake-place-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  process.env.BACKUP_DATA_DIR = join(root, "settings");
  const require = createRequire(import.meta.url);
  const { update, read, addLog, readHistory, dataDir } = require("../dist/lib/store.js");
  assert.equal(dataDir, process.env.BACKUP_DATA_DIR);
  const { dropAt } = require("../dist/lib/disks.js");
  const { removeFile } = require("../dist/lib/remove-file.js");
  const { shelfOf } = require("../dist/lib/kept-log.js");
  const { MARKER } = require("../dist/lib/status.js");
  const first = join(root, "first"), second = join(root, "second");
  const job = { id: "sample", name: "sample", type: "folder", source: join(root, "source"), dest: first, keep: 5, more: [{ id: "second", dest: second }] };
  const files = [1, 2, 3, 4].map((n) => `test-2000010${n}-000000.zip`), then = Date.now() - 60000;
  for (const dir of [first, second]) {
    await mkdir(dir, { recursive: true });
    for (const name of files) await writeFile(join(dir, name), "fake");
    await writeFile(join(dir, MARKER), JSON.stringify({ jobId: job.id, type: job.type, source: job.source, snapshots: files }));
  }
  await mkdir(job.source);
  await update((d) => {
    d.jobs.push(job);
    files.forEach((name, i) => addLog(d, job.id, { ok: true, message: name, names: { first: name, second: name }, size: 4, at: new Date(then + i * 1000).toISOString(), durationMs: 1 }));
  });
  const names = (log, place, count) => shelfOf({ ...job, counts: { first: count.first, second: count.second } }, log, place, 0, 100).items.map((e) => e.message);
  const both = async (counts, one, two) => {
    for (const log of [await readHistory(job.id), (await read()).logs[job.id].concat((await readHistory(job.id)).slice((await read()).logs[job.id].length))]) {
      assert.deepEqual(names(log, "first", counts), one);
      assert.deepEqual(names(log, "second", counts), two);
    }
  };
  const [a, b, c, d] = files;
  await both({ first: 4, second: 4 }, [d, c, b, a], [d, c, b, a]);

  await dropAt(job.id, "first", c, false);
  await assert.rejects(access(join(first, c)));
  await access(join(second, c));
  await both({ first: 3, second: 4 }, [d, b, a], [d, c, b, a]);

  await dropAt(job.id, "second", b, false);
  await both({ first: 3, second: 3 }, [d, b, a], [d, c, a]);

  // The last file of a backup takes it out altogether.
  await dropAt(job.id, "second", c, false);
  assert.equal((await readHistory(job.id)).find((e) => e.message === c).gone, true);
  await both({ first: 3, second: 2 }, [d, b, a], [d, a]);

  await removeFile(job.id, (await readHistory(job.id)).find((e) => e.message === d), d);
  await both({ first: 2, second: 1 }, [b, a], [a]);
});