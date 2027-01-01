import { read, update } from "./store";

// Somebody copied or moved a file by hand to where the same one had been kept by itself: from now on it is theirs, and is never deleted for the count.
async function claim(id: string, is: (line: string, file: { name: string; guest?: string }) => boolean) {
  const mine = (await read()).archived?.[id];
  if (!mine || !Object.entries(mine).some(([line, { files }]) => files.some((f) => is(line, f)))) return;
  await update((d) => { for (const [line, one] of Object.entries(d.archived?.[id] ?? {})) one.files = one.files.filter((f) => !is(line, f)); });
}
export const claimCopy = (id: string, store: string, name: string) => claim(id, (line, f) => line === store && f.name === name);
export const claimGuest = (id: string, guest: string) => claim(id, (_, f) => f.guest === guest);
