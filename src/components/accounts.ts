import { useEffect, useSyncExternalStore } from "react";
import type { Spot } from "@/lib/file-eggs";
import { signsIn } from "@/lib/steps";
import type { Drive } from "@/lib/types";
import { mailOn, OURS } from "@/lib/virtual-id";
import { paged } from "./paged";

// Whose account each cloud store is. Every PC tells it of its own stores: another PC can be connected with another account.
const AGAIN = 60_000; // ms until a PC is asked anew, while something of it is on the page
type Told = { by: Record<string, string>; at: number; asked?: true };
const told = new Map<string, Told>(), pages = new Set<() => void>();
let turn = 0;

export const UNKNOWN = "계정 모름";
export const placeAccount = (job: string, place: string) => `place ${job} ${place}`;
export const storeAccount = (id = "") => `store ${id}`;
export const spotAccount = (job: string, { copy, id, file }: Pick<Spot, "copy" | "id" | "file">) => (copy ? storeAccount(file.depot) : placeAccount(job, id));
// Only those where one signs in have an account; the others have a key, which is never shown.
export const tellsAccount = (drive?: { s3?: Pick<NonNullable<Drive["s3"]>, "kind"> }) => !!drive && (!drive.s3 || signsIn(drive.s3));

function look(pc: string) {
  const known = told.get(pc);
  if (pc.startsWith(OURS) || known?.asked || Date.now() - (known?.at ?? 0) < AGAIN) return;
  const keep = (by: Told["by"]) => { told.set(pc, { by, at: Date.now() }); turn++; for (const page of pages) page(); };
  told.set(pc, { by: {}, at: 0, ...known, asked: true });
  // One that cannot be reached now has the same accounts as before.
  paged<{ accounts?: Told["by"] }>(pc, "/api/disks/accounts", async () => ({})).then(({ accounts }) => keep(accounts ?? {}), () => keep(known?.by ?? {}));
}

const listen = (page: () => void) => { pages.add(page); return () => { pages.delete(page); }; };
// Empty while a PC has not answered for the first time.
export function useAccounts(pcs: string[]) {
  useSyncExternalStore(listen, () => turn);
  const all = JSON.stringify([...new Set(pcs)]);
  useEffect(() => {
    const ask = () => { for (const pc of JSON.parse(all) as string[]) look(pc); };
    ask();
    const timer = setInterval(ask, AGAIN);
    return () => clearInterval(timer);
  }, [all]);
  return (pc: string, key: string) => (pc.startsWith(OURS) ? mailOn(pc) : told.get(pc)?.by[key] ?? (told.get(pc)?.at ? UNKNOWN : ""));
}
