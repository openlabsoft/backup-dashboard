import type { ExploreCloud, ExploreDrive, ExploreEntry, ExplorePage, ExploreStore } from "@/lib/explore-types";
import type { PcView } from "@/lib/types";
import type { Spot } from "./link";
import type { Roots } from "./state";

// The clouds of all PCs. An account that several PCs are connected with is one: it is read by way of one of them, and by another when that one is off.
type On<T> = { pc: string } & T;
// pc, drive: how it is read now; all: every way to it; names: of the PCs that are connected with it; stores: the folders in it that are stores.
export type Account = { key: string; pc: string; drive: ExploreDrive; cloud: ExploreCloud; all: On<{ drive: ExploreDrive }>[]; names: string[]; stores: On<{ store: ExploreStore }>[] };

export const isAccount = (path: string) => path.startsWith("cloud:@");
export const signed = ({ kind }: ExploreCloud) => ["google", "onedrive", "dropbox"].includes(kind);
export const cloudOf = (page: ExplorePage | null | undefined) => (page?.store ? page.store.cloud : page?.cloud);
// Whose it is, or for one without an account where it is.
export const ownerOf = (cloud: ExploreCloud, at = "") => cloud.account ?? (signed(cloud) ? "계정 모름" : at);
// A PC with an older version does not tell in which account a store lies.
export const liesIn = (store: ExploreStore, drive: ExploreDrive) => (store.top !== undefined ? store.top === drive.path
  : !!store.cloud && !!drive.cloud && (store.path === drive.path || (store.cloud.kind === drive.cloud.kind && !!store.cloud.account && store.cloud.account === drive.cloud.account)));

export function accountsOf(pcs: PcView[], rootsOf: (pc: string) => Roots | undefined): Account[] {
  type Way = On<{ drive: ExploreDrive; name: string; stores: ExploreStore[]; worth: number }>;
  const ways = pcs.flatMap((pc): Way[] => {
    const { drives = [], stores = [], whole = false } = rootsOf(pc.id)?.roots ?? {};
    // First one that answers, then one that shows the whole account and not only the stores.
    return drives.filter((one) => one.cloud).map((drive) => { const its = stores.filter((one) => liesIn(one, drive)); return { pc: pc.id, drive, name: pc.name, stores: its, worth: (pc.online ? 4 : 0) + (drive.no ? 0 : 2) + (whole && its.some((one) => one.top) ? 1 : 0) }; });
  });
  return [...Map.groupBy(ways, ({ pc, drive }) => drive.same ?? `${pc} ${drive.path}`)].map(([key, all]) => {
    const { pc, drive } = all.reduce((best, one) => (one.worth > best.worth ? one : best));
    return { key: `cloud ${key}`, pc, drive, cloud: drive.cloud!, all: all.map((one) => ({ pc: one.pc, drive: one.drive })), names: [...new Set(all.map((one) => one.name))], stores: all.flatMap((one) => one.stores.map((store) => ({ pc: one.pc, store }))) };
  });
}

const low = (text: string) => text.normalize("NFC").toLowerCase();
function partsOf(accounts: Account[], pc: string, path: string) {
  if (!isAccount(path)) return;
  const cut = path.indexOf("|"), top = cut < 0 ? path : path.slice(0, cut), its = accounts.find((one) => one.all.some((way) => way.pc === pc && way.drive.path === top));
  return its && { its, ref: cut < 0 ? "" : path.slice(cut + 1) };
}
// The store of a PC that a folder of an account is. The program knows only those of its own PC.
function insideOf({ stores, cloud }: Account, ref: string) {
  const same = cloud.kind === "onedrive" || cloud.kind === "dropbox" ? (a: string) => low(a) === low(ref) : (a: string) => a === ref;
  return ref ? stores.filter(({ store }) => store.sub && same(store.sub)) : [];
}
export function storeAt(accounts: Account[], pc: string, { path, folder, store }: ExploreEntry): ExploreEntry["store"] {
  const at = store || !folder ? undefined : partsOf(accounts, pc, path), one = at && insideOf(at.its, at.ref)[0]?.store;
  return store ?? (one && { role: one.role, shared: one.shared, name: one.name });
}
export function marked<T extends ExplorePage | null>(accounts: Account[], pc: string, page: T): T {
  if (!page?.cloud) return page;
  return { ...page, entries: page.entries.map((one) => { const store = storeAt(accounts, pc, one); return store === one.store ? one : { ...one, store }; }) };
}
// Where a folder of an account is read now: in a store by the PC that knows what lies there, and by another PC when its own is off.
export function settled(accounts: Account[], pcs: PcView[], spot: Spot): Spot {
  const at = spot.kind === "folder" ? partsOf(accounts, spot.pc, spot.path) : undefined, on = (id: string) => !!pcs.find((pc) => pc.id === id)?.online;
  if (spot.kind !== "folder" || !at) return spot;
  const { its, ref } = at, shop = insideOf(its, ref).find(({ pc, store }) => pc !== spot.pc && on(pc) && !store.no);
  if (shop) return { kind: "folder", pc: shop.pc, path: shop.store.path };
  if (on(spot.pc) || !on(its.pc) || its.drive.no || (ref && !isAccount(its.drive.path))) return spot;
  return { kind: "folder", pc: its.pc, path: ref ? `${its.drive.path}|${ref}` : its.drive.path };
}
