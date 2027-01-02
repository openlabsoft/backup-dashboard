import type { DisksView } from "@/lib/disks";
import { disksPage, FILES_PER_PAGE, type DisksPage, type FilesAsked, type FilesPage, filesPage, type Folder, type Use, usesPage } from "@/lib/disk-pages";
import type { Page } from "@/lib/pages";
import { ask } from "./ask";
import { at } from "./me";
import { paged, query } from "./paged";

// What the page for the disks asks of each PC. One with an older version says everything at once: the pages are made of that here.
const wholes = new Map<string, { turn: number; value: Promise<DisksView> }>();
function wholeOf(pc: string, turn: number, open = false) {
  const key = `${pc} ${open}`;
  let known = wholes.get(key);
  if (known?.turn !== turn) wholes.set(key, known = { turn, value: ask<DisksView>(at(pc, `/api/disks${open ? "?open=yes" : ""}`)) });
  return known.value;
}
export type Row = Use | Folder;
export type Pages<T> = Page<T> & { soon?: true };
export const rowKey = (row: Row) => ("what" in row ? `${row.what} ${row.job}` : `${row.id} ${row.place.id}`);
export const readSpots = (pc: string, turn: number, after?: string) => paged<DisksPage>(pc, `/api/disks/page${query({ after })}`, async () => disksPage(await wholeOf(pc, turn), after));
export const readUses = (pc: string, turn: number, spot: string, after?: string) => paged<Pages<Row>>(pc, `/api/disks/uses${query({ spot, after })}`, async () => usesPage(await wholeOf(pc, turn), spot, after));
export const readFiles = (pc: string, turn: number, of: FilesAsked & { spot: string }, open: boolean, after?: string) => paged<FilesPage>(pc, `/api/disks/files${query({ ...of, open: open ? "yes" : "", after })}`, async () => filesPage(await wholeOf(pc, turn, open), of, after));

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
// One page of the files of one card at one place: of a month, or of the newest one there. The answer of an older version has no months.
export async function readPage(pc: string, turn: number, of: { spot: string; card: string; place: string; month?: string }, page: number, left: () => boolean): Promise<FilesPage> {
  let its = await readFiles(pc, turn, { ...of, zone, page: String(page) }, true);
  // Still older ones only know what comes after another. Stop at the batch containing the requested page.
  if (its.page === undefined) {
    const number = Math.max(1, Math.min(page, Math.ceil(its.total / FILES_PER_PAGE)));
    let from = (number - 1) * FILES_PER_PAGE;
    while (!left() && its.next && from >= its.items.length) {
      from -= its.items.length;
      its = await readFiles(pc, turn, of, true, its.next);
    }
    its = { ...its, items: its.items.slice(from, from + FILES_PER_PAGE), page: number };
  }
  return its;
}
