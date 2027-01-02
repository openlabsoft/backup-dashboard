import type { ExploreFind } from "@/lib/explore-types";
import { OWN } from "../me";

// Where the explorer can be, as it stands in its address: the start page, the disks of a PC, or a folder there.
export type Spot = { kind: "home" } | { kind: "pc"; pc: string } | { kind: "folder"; pc: string; path: string };
// From the dashboard (open: what is in it is to be shown): a backup file, or without a name the folder of a card in one of its places. It is looked up once the page is open.
export type Sought = ExploreFind & { pc: string; open?: boolean };

const PAGE = "/explorer.html";
const write = (all: Record<string, string | undefined>) => {
  const query = new URLSearchParams(Object.entries(all).filter((one): one is [string, string] => one[1] !== undefined)).toString();
  return query ? `${PAGE}?${query}` : PAGE;
};
// What stands behind the "#" is never sent: the names of folders on the PC of the browser stay there.
export const spotLink = (spot: Spot) => (spot.kind === "home" ? PAGE : spot.pc === OWN ? `${PAGE}#${encodeURIComponent(spot.kind === "folder" ? spot.path : OWN)}` : write({ pc: spot.pc, path: spot.kind === "folder" ? spot.path : undefined }));
export const fileLink = ({ pc, job, place, name, open }: Sought) => write({ pc, job, place, name, open: open ? "1" : undefined });
export const openExplorer = (link = PAGE) => void window.open(link, "_blank", "noopener");

function ownSpot(hash: string): Spot | undefined {
  try { const path = decodeURIComponent(hash.slice(1)); return !path.startsWith(OWN) ? undefined : path === OWN ? { kind: "pc", pc: OWN } : { kind: "folder", pc: OWN, path }; } catch { return undefined; }
}
export function readLink(search: string, hash = ""): { spot: Spot; sought?: Sought } {
  const own = ownSpot(hash);
  if (own) return { spot: own };
  const query = new URLSearchParams(search), pc = query.get("pc"), path = query.get("path"), job = query.get("job"), place = query.get("place");
  if (pc === null) return { spot: { kind: "home" } };
  if (job && place) return { spot: { kind: "pc", pc }, sought: { pc, job, place, name: query.get("name") ?? undefined, open: query.has("open") } };
  return { spot: path ? { kind: "folder", pc, path } : { kind: "pc", pc } };
}
