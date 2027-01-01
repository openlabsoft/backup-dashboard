import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { JobView } from "@/lib/types";
import { countAt, keptLog, laidOut, mostOf, type Shelf, shelfOf } from "./egg-log";
import { paged, query } from "./paged";

// The popup with all backups shows those of each place in pages, and reads no more than what is on them.
export const LINES = 8; // of eggs under one place
const TILE = 148, GAP = 8, SIDES = 22; // px, the same as .all in the styles: how wide an egg is at least, what is between two, and what is beside them

type Part = Shelf & { of: string; start: number; count: number };

// first: which one of a place is the first that is seen. With another width of the window it stays on the page that is shown.
export function useEggPages(job: JobView, places: string[], open: boolean, frame: RefObject<HTMLElement | null>, revision: number) {
  const [each, setEach] = useState(0), [first, setFirst] = useState<Record<string, number>>({}), [known, setKnown] = useState<Record<string, Part>>({});
  useLayoutEffect(() => {
    const node = frame.current;
    if (!open || !node) return;
    // The popup is only as wide as it will be once it is shown.
    const measure = () => { if (node.clientWidth) setEach(Math.max(1, Math.floor((node.clientWidth - SIDES + GAP) / (TILE + GAP)))); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [open, frame]);
  const size = each * LINES;
  const pages = Object.fromEntries(places.map((id) => {
    const many = Math.min(mostOf(job), countAt(job, id) ?? 0), last = size ? Math.max(1, Math.ceil(many / size)) : 1;
    const page = size ? Math.min(last, Math.floor((first[id] ?? 0) / size) + 1) : 1, start = (page - 1) * size;
    return [id, { many, pages: last, page, start, count: Math.min(size, many - start) }];
  }));

  // Whatever changes at the backups, what is shown is read anew, and stays until that is here.
  const of = `${job.id} ${job.log[0]?.at} ${job.count} ${JSON.stringify(job.counts)} ${revision}`;
  const wanted = open && size ? JSON.stringify([of, places.map((id) => [id, pages[id].start, pages[id].count])]) : "";
  const now = useRef({ job, pages, known });
  useEffect(() => { now.current = { job, pages, known }; });
  useEffect(() => {
    if (!wanted) return;
    let left = false;
    const { job, pages, known } = now.current;
    for (const [id, { start, count }] of Object.entries(pages)) {
      const had = known[id];
      if (!count || (had?.of === of && had.start === start && had.count === count)) continue;
      const put = (part: Shelf) => { if (!left) setKnown((all) => ({ ...all, [id]: { ...part, of, start, count } })); };
      paged<Shelf>(job.pc ?? "", `/api/jobs/${job.id}/log/shelf${query({ place: id, start, count })}`, async () => shelfOf(job, await keptLog(job), id, start, count))
        .then(put, () => put({ items: [], known: 0, all: 0, names: 0, sums: {} })); // only their numbers then
    }
    return () => { left = true; };
  }, [wanted, of]);

  const turn = (id: string, page: number) => setFirst((all) => ({ ...all, [id]: (page - 1) * size }));
  return { pages, by: known, size, turn, turned: first, begin: () => setFirst({}) };
}

export const everyName = async (job: JobView) => laidOut(job, await keptLog(job));
