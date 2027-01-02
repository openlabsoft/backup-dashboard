import { setMark } from "./file-marks";
import { guest, GUEST } from "./guests";
import { OUT, outAt } from "./outs";
import { cardEggs } from "./recent-eggs";
import { read } from "./store";

// Puts a note or a lock on one backup file by hand. Only on one that is there now.
export async function markFile({ id, place, name, note, lock }: Record<string, unknown>) {
  const at = { job: String(id ?? ""), place: String(place ?? ""), name: String(name ?? "") }, none = () => new Error("없는 백업 파일");
  if (at.place.startsWith(GUEST)) {
    const { one } = await guest(at.place);
    if (one.job.id !== at.job || one.name !== at.name) throw none();
    return setMark(at, one.job, { note, lock });
  }
  const job = (await read()).jobs.find((j) => j.id === at.job);
  if (!job) throw new Error("없는 백업");
  if (job.method === "sync") throw new Error("동기화 백업은 메모와 잠금 불가");
  if (at.place.startsWith(OUT)) await outAt(job.id, at.place, at.name);
  else if (!(await cardEggs(new Set([job.id]), true)).get(job.id)?.eggs.some((egg) => egg.spots.some(({ file }) => file.place === at.place && file.name === at.name))) throw none();
  return setMark(at, job, { note, lock });
}
