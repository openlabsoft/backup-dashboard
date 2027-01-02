import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import { afresh } from "./changed";
import { notCopying } from "./copies";
import { saveDepot } from "./depots";
import { MOST } from "./limits";
import { openDest } from "./marker";
import { only, ordinaryOf } from "./places";
import { lookAgain } from "./room";
import { addAct, type Data, read, shared, update } from "./store";
import type { Job } from "./types";
import { checkPlace, storeFields } from "./validate";

// A folder that was found in the explorer becomes a store: one for all backups, or only of some cards. Nothing in the folder is touched, and no card loses a place that it has.
const jobOf = (d: Data, id: string) => {
  const job = d.jobs.find((j) => j.id === id);
  if (!job) throw new Error("없는 백업");
  if (job.draft) throw new Error(`"${job.name}" 백업 카드 설정 필요`);
  return job;
};
const others = (d: Data, id: string) => d.jobs.filter((j) => j.id !== id);

export async function makeStore(dest: string, role: "backup" | "permanent", name: string, both: boolean, cards: string[]) {
  const copy = role === "permanent", called = name.trim().slice(0, 40);
  if (!(await fs.stat(dest).catch(() => null))?.isDirectory()) throw new Error("폴더가 없음");
  if (shared.updating) throw new Error("버전업 중. 끝난 뒤 가능");
  if (both) {
    if (!called) throw new Error("이름 필요");
    const { wrong } = await saveDepot(randomUUID().slice(0, 8), { name: called, dest, copy });
    if (wrong?.length) throw new Error(wrong[0]);
  } else {
    if (!cards.length) throw new Error("백업 카드 선택 필요");
    if (!copy && cards.length > 1) throw new Error("백업 저장소는 백업 카드 한 개만 선택 가능. 여러 카드는 공용으로 설정");
    const id = randomUUID().slice(0, 8), withPlace = (job: Job): Job => ({ ...job, more: [...job.more ?? [], { id, dest: "" }] });
    const check = (d: Data, job: Job) => checkPlace(withPlace(job), id, dest, others(d, job.id));
    if (!copy) { // whether another backup, or one of another PC, saves there already
      const d = await read(), job = jobOf(d, cards[0]);
      await openDest(only(job, { dest: check(d, job) }));
    }
    await update((d) => {
      for (const job of cards.map((card) => jobOf(d, card))) {
        notCopying(job.id);
        if (shared.active.has(job.id)) throw new Error(`"${job.name}" 백업 중. 끝난 뒤 가능`);
        const now: Job = { ...job };
        if (copy) {
          if (job.method === "sync") throw new Error(`"${job.name}"은 동기화 백업이라 영구 저장소 사용 불가`);
          if ((job.stores?.length ?? 0) + (d.cardClouds ?? []).filter((s) => s.owner === job.id).length >= MOST.places) throw new Error(`영구 저장소는 ${MOST.places}곳까지`);
          const was = (job.stores ?? []).map((s) => ({ id: s.id, dest: s.dest, ...(s.depot && { share: "yes", depot: s.depot.id }) }));
          const made = storeFields([...was, { id: randomUUID().slice(0, 8), name: called, dest }], job, others(d, job.id), { job, depots: d.depots ?? [] }, job.stores).at(-1)!;
          now.stores = [...job.stores ?? [], made];
        } else {
          if (ordinaryOf(job).length >= MOST.places) throw new Error(`저장 위치는 ${MOST.places}곳까지`);
          now.more = [...job.more ?? [], { id, dest: check(d, job) }];
          if (called) now.called = { ...job.called, [id]: called };
          afresh(d, job.id, job, now);
          delete d.trials?.[job.id];
        }
        addAct(d, now, `설정 변경 (${copy ? "영구 저장소" : "저장할 위치"})`);
        d.jobs[d.jobs.indexOf(job)] = now;
      }
    });
  }
  lookAgain();
  shared.changed?.();
}