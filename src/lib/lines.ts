import fs from "node:fs/promises";

// The files with one record in each line: they only grow, and the pages go through them again and again. So what was read is kept for a while, and read anew only when the file is another one.
const KEEP = 60 * 1000; // ms without being asked for
type Known = { mark: string; used: number; records: Promise<unknown[]> };
const files = new Map<string, Known>();
let tidying: NodeJS.Timeout | undefined;

function tidy() {
  tidying = undefined;
  for (const [file, { used }] of files) if (Date.now() - used >= KEEP) files.delete(file);
  if (files.size) later();
}
function later() { tidying ??= setTimeout(tidy, KEEP).unref(); }

// Another one as soon as anything was written to the file.
export const markOf = (file: string) => fs.stat(file).then(({ size, mtimeMs, ino }) => `${size} ${mtimeMs} ${ino}`, () => "");

// Something worked out from such files that is asked for again and again: kept for as long as they are, and worked out anew when `mark` is another one.
export function remembered<T>(name: string, mark: string, make: () => Promise<T>): Promise<T> {
  let known = files.get(name);
  if (known?.mark !== mark) {
    known = { mark, used: 0, records: make() as Promise<never> };
    files.set(name, known);
    const mine = known;
    mine.records.catch(() => { if (files.get(name) === mine) files.delete(name); });
  }
  known.used = Date.now();
  later();
  return known.records as Promise<unknown> as Promise<T>;
}

// In the order of the file. The list is the caller's own, the records in it are not to be changed.
export async function readLines<T>(file: string, parse: (text: string) => T[]): Promise<T[]> {
  const { size, mtimeMs, ino } = await fs.stat(file), mark = `${size} ${mtimeMs} ${ino}`;
  let known = files.get(file);
  if (known?.mark !== mark) {
    known = { mark, used: 0, records: fs.readFile(file, "utf8").then(parse) };
    files.set(file, known);
    known.records.catch(() => files.delete(file));
  }
  known.used = Date.now();
  later();
  return [...await known.records] as T[];
}
