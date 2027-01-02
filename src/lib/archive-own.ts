import { read, update } from "./store";
import { sharing } from "./store-fault";

// Somebody copied or moved a file by hand to where the same one had been kept by itself: from now on it is theirs, and is never deleted for the count.
async function claim(id: string, is: (line: string, file: { name: string; guest?: string }) => boolean) {
  const mine = (await read()).archived?.[id];
  if (!mine || !Object.entries(mine).some(([line, { files }]) => files.some((f) => is(line, f)))) return;
  await update((d) => { for (const [line, one] of Object.entries(d.archived?.[id] ?? {})) one.files = one.files.filter((f) => !is(line, f)); });
}
export async function claimCopy(id: string, store: string, name: string) {
  const job = (await read()).jobs.find((j) => j.id === id), lines = new Set([store, ...job ? sharing(job, store).map((s) => s.id) : []]);
  await claim(id, (line, f) => lines.has(line) && f.name === name);
}
export const claimGuest = (id: string, guest: string) => claim(id, (_, f) => f.guest === guest);
