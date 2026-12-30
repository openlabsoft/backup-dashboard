import { asJob } from "./depot-place";
import { connection, type Folder, nameFolder } from "./google";
import { drivesOf, folderIn, spread } from "./places";
import { read, update } from "./store";
import type { Drive, Job, Way } from "./types";

// Where a folder in Google Drive really is, by the names of the folders around it: its address says nothing to a person. The names are read when something is saved, tested or backed up,
// and kept here for the page, so that looking at it asks nobody. They are only to be looked at: no backup needs them, and none fails or waits because of them.
type Data = Awaited<ReturnType<typeof read>>;
const placesIn = ({ jobs, depots = [], trash = [] }: Data) => [...jobs, ...trash.map((t) => t.job), ...depots.map(asJob)];
const googles = (job: Job) => spread(job).filter(({ drive }) => drive && !drive.s3 && connection(drive) === "ok" && folderIn(drive.folder));

const keep = (found: Record<string, Way>) => update((d) => {
  const used = new Set(drivesOf(placesIn(d)).map((drive) => folderIn(drive.folder)));
  d.ways = Object.fromEntries(Object.entries({ ...d.ways, ...found }).filter(([id]) => used.has(id)));
});
const same = (a: Way | undefined, b: Way) => a?.mine === b.mine && a?.names?.length === b.names.length && a.names.every((name, i) => name === b.names[i]);

// A manual test already read the leaf. A parent or cache failure must not invalidate that test.
export async function wayNow(job: Job, address: string, first: Folder): Promise<Way | undefined> {
  const id = folderIn(address);
  if (!id) return;
  const way = await nameFolder(job, id, first).catch(() => first.name ? { names: [first.name], at: new Date().toISOString() } : undefined);
  if (way) await keep({ [id]: way }).catch(() => undefined);
  return way;
}

export async function learnWays(which: (job: Job) => boolean) {
  try {
    const d = await read(), found: Record<string, Way> = Object.create(null), seen = new Set<string>();
    for (const job of placesIn(d).filter(which).flatMap(googles)) {
      const id = folderIn(job.drive!.folder)!;
      if (seen.has(id)) continue;
      seen.add(id);
      const way = await nameFolder(job, id).catch(() => undefined);
      if (way && !same(d.ways?.[id], way)) found[id] = way;
    }
    if (Object.keys(found).length) await keep(found);
  } catch {
    // Optional display metadata. Never log provider responses or credentials.
  }
}

// What the page gets with a place.
export function wayOf({ ways }: Pick<Data, "ways">, drive: Drive): Way | undefined {
  const id = !drive.s3 && folderIn(drive.folder);
  return id && ways && Object.hasOwn(ways, id) ? ways[id] : undefined;
}
