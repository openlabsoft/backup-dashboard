import path from "node:path";
import { storeDir } from "./copies";
import { isListed, STORE_PLACE, placesOf } from "./places";
import { cardQuestion } from "./relay-card";
import { virtualId, type VirtualPart } from "./relay-virtual";
import { needsTemp } from "./steps";
import { tempOf, type Data } from "./store";
import { takes } from "./takes";
import type { Drive, Took, Way } from "./types";
import { copiesOf } from "./virtual/stores";
import { virtualTakes } from "./virtual/takes";
import { subOf } from "./virtual/world";
import { wayOf } from "./ways";

// For an opened card on the phone: where its folders are and what each takes up, as its lines on the page say it.
// id: "temp", or that of the line in the answer of "files" with lines "stores". copy: what is copied, where that is not the path itself.
const KINDS = ["backups", "mine", "ours", "others"] as const; // what of it are backup files, see Took
type Line = { id: string; path: string; copy?: string } & Pick<Took, "state" | "bytes" | "files" | "again" | (typeof KINDS)[number]>;
export type TakesAnswer = { page: 1; pages: 1; total: number; data: Line[] };
const WAIT = 8000, AGAIN = 400; // ms: how long one that waits is held at most, and how often it is looked at meanwhile
const MOST = 100, LONGEST = 4000; // lines, and letters in one path

const written = (way: Way | undefined, folder: string) => way && [...(way.mine ? ["내 드라이브"] : []), ...way.names].join(" / ") || folder;
const answer = (data: Line[]): TakesAnswer => ({ page: 1, pages: 1, total: data.length, data: data.slice(0, MOST) });

export async function phoneTakes(d: Data, question: Record<string, unknown>, virtual?: VirtualPart): Promise<TakesAnswer> {
  const { card } = cardQuestion({ card: question.card, page: question.page }), made_up = virtualId(card);
  if (made_up && !virtual || virtual?.pc && !made_up) throw Error();
  const line = (id: string, at: string, its: Took | undefined, drive?: Drive, way?: Way): Line[] => {
    const folder = drive ? drive.folder : at, shown = drive ? written(way, folder) : at;
    return folder ? [{ id, path: shown, ...(shown !== folder && { copy: folder }), state: its?.state ?? "unknown", ...(its?.bytes !== undefined && { bytes: its.bytes, files: its.files }), ...Object.fromEntries(KINDS.flatMap((kind) => (its?.[kind] ? [[kind, its[kind]]] : []))), ...(its?.again && { again: true as const }) }] : [];
  };
  if (made_up) {
    const job = virtual!.jobs.find((j) => j.id === card);
    if (!job || job.draft) throw Error();
    return virtual!.world.run(() => {
      const sizes = virtualTakes(job), [first] = placesOf(job);
      return answer([...(needsTemp(job) ? line("temp", job.tempDir ?? "", sizes.temp) : []),
        ...(job.placeOff ? [] : line(job.depot?.id ?? job.id + ":first", first.dest, sizes[first.id], first.drive, first.drive?.way)),
        ...copiesOf(job).flatMap(({ store, place }) => line(store.depot?.id ?? job.id + ":store:" + store.id, store.dest && path.win32.join(store.dest, store.depot?.sub ?? subOf(job)), sizes[place]))]);
    });
  }
  const job = d.jobs.find((j) => j.id === card);
  if (!job || job.draft) throw Error();
  let sizes = await takes(job, d, question.wait === true);
  for (const until = Date.now() + WAIT; question.wait === true && Date.now() < until && Object.values(sizes).some((its) => its.state === "looks" || its.again);) {
    await new Promise((go) => setTimeout(go, AGAIN));
    sizes = await takes(job, d, true);
  }
  const clouds = (d.cardClouds ?? []).flatMap((s) => { const depot = s.owner !== job.id ? undefined : s.link ? d.depots?.find((one) => one.id === s.link) : s; return depot?.drive ? [{ id: depot.id, drive: depot.drive }] : []; });
  return answer([...(needsTemp(job) ? line("temp", tempOf(job), sizes.temp) : []),
    ...placesOf(job).filter(isListed).flatMap((p) => line(p.depot?.id ?? job.id + ":" + p.id, p.dest, sizes[p.id], p.drive, p.drive && wayOf(d, p.drive))),
    ...(job.stores ?? []).flatMap((s) => line(s.depot?.id ?? job.id + ":store:" + s.id, s.dest && storeDir(job, s), sizes[STORE_PLACE + s.id])),
    ...clouds.flatMap(({ id, drive }) => line(id, "", sizes[STORE_PLACE + id], drive, wayOf(d, drive)))]);
}

// Only these fields may cross from a connected PC.
export function peerTakes(said: TakesAnswer): TakesAnswer {
  if (!Array.isArray(said?.data)) throw Error();
  const whole = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  return answer(said.data.slice(0, MOST).flatMap(({ id, path: at, copy, state, bytes, files, again, ...more }) =>
    typeof id !== "string" || typeof at !== "string" || !["looks", "none", "unknown", "done"].includes(state) ? []
      : [{ id: id.slice(0, 250), path: at.slice(0, LONGEST), ...(typeof copy === "string" && { copy: copy.slice(0, LONGEST) }), state, ...(whole(bytes) && whole(files) && { bytes, files }), ...Object.fromEntries(KINDS.flatMap((kind) => { const sum = more[kind]; return whole(sum?.bytes) && whole(sum.files) ? [[kind, { files: sum.files, bytes: sum.bytes }]] : []; })), ...(again === true && { again }) }]));
}
