import type { JobType, Look, S3 } from "./types";

// What the backup file explorer and the program tell each other, see server/explore.controller.ts and components/explorer. Everything is of one PC; another one is asked through /api/pc/<id>.
// path: where something is, as the program of that PC calls it. The page only keeps it, hands it back and never takes it apart: in a cloud it is no path of a disk.
export type ExploreCloud = { kind: "google" | S3["kind"]; account?: string }; // account: none when it is not known
export type ExploreRole = "backup" | "permanent";
export type ExploreCard = { id: string; name: string; type: JobType };

// A disk, or a cloud of this PC. null: it does not tell.
export type ExploreDrive = { path: string; name: string; label?: string; cloud?: ExploreCloud; total: number | null; free: number | null; used: number | null; no?: string; same?: string }; // no: why it cannot be opened; same: of a cloud whose account is known, alike on every PC that is connected with it. path: of a cloud, the top of the account
export type ExploreStore = { path: string; id: string; name: string; role: ExploreRole; shared: boolean; at: string; cloud?: ExploreCloud; cards: ExploreCard[]; total: number | null; free: number | null; used: number | null; no?: string; top?: string; sub?: string }; // top, sub: of one in a cloud, the path of its account and what its folder is called there, see insideOf() in explorer/clouds.ts; used: where no total is told, the sum of the backup files; id: of the shared store, or of the place or store of a card; at: its folder in words
export type ExploreRoots = { whole: boolean; drives: ExploreDrive[]; stores: ExploreStore[] }; // whole: this member may look at the whole PC, not only at the stores

// A backup file: what the addresses that move, copy and delete take. copy: it lies in a permanent store. nth: 1 is the newest of its card. main: what the log calls the backup, by which it is downloaded; none when the log does not know it, or for a copy.
export type ExploreFile = { card: ExploreCard; place: string; name: string; depot?: string; copy: boolean; guest?: string; at?: string; nth?: number; parts?: number; main?: string; sync?: true; shape: "whole" | "split" | "folder"; drill?: "ok" | "failed" | "skipped" } & Look;
export type ExploreDo = "move" | "copy" | "rename" | "delete";

// One line. A backup that is a folder is a file here (`file`, and `folder` false).
export type ExploreEntry = {
  path: string; name: string; folder: boolean;
  bytes: number | null; // null: not known, or still measured
  at: string | null; // when it was changed
  file?: ExploreFile;
  store?: { role: ExploreRole; shared: boolean; name: string }; // this folder is a store
  cards?: ExploreCard[]; // that keep their backups in this folder
  inside?: { backups: number; others: number } | "looks"; // of a folder in a store: how many backup files, and how many other things. looks: still counted
  no?: Partial<Record<ExploreDo, string>>; // what cannot be done with it, and why. Of what is no backup file: all four, but a folder with nothing in it can be deleted
  files?: number; // of a folder in a zip: all files below it
  drop?: string; // of a folder: why nothing can be put into it; empty when it can; none when that is to be asked first
  // Only of what lies outside of the stores, on a PC that can do this. free: the same as `no` for an administrator who turned the editing there on; take: why no backup file can be put into this folder.
  free?: Partial<Record<ExploreDo, string>>; take?: string;
};
export type ExploreStep = { path: string; name: string };
export type ExplorePage = {
  path: string; name: string; way: ExploreStep[]; // way: from the disk or the store down to this one, itself included
  up: string | null; // null: the page with the disks comes next
  store?: { path: string; name: string; role: ExploreRole; shared: boolean; cloud?: ExploreCloud }; // the store that it lies in
  cloud?: ExploreCloud; // of a folder in a cloud that lies outside of the stores
  note?: string; // why not all of that cloud is seen here
  entries: ExploreEntry[]; next?: string; total: number;
  make?: string; // why no folder can be made here; empty when it can
  drop?: string; // why nothing can be put here; empty when it can
  send?: string; // why a phone can send no file of its own here; empty when it can; none in a cloud
  take?: string; // of a folder outside of the stores: why no backup file can be put here; empty when it can
  into?: string; // why this folder cannot be set as a store; empty when it can
  zip?: { path: string; name: string; files: number; folders: number; bytes: number; left: number }; // it is in this zip, which can be looked at and taken from, see explore-zip.ts. The sums are of all in it, unpacked; left: files that are not shown, as their names lead out of every folder
};
export type ExploreSort = "name" | "at" | "bytes" | "card";
// The body of POST /api/explore/list. word: only what has it in its name, `deep` also in the folders below.
// eggs: the folders that are here, then every backup file here and in the folders below, card by card and the newest first; what is no backup is left out. Outside a store it is as without it.
export type ExploreAsk = { eggs?: true; path: string; after?: string; sort?: ExploreSort; down?: boolean; word?: string; deep?: boolean };
// The body of POST /api/explore/find, which answers with { path, entry }: the folder that a backup file lies in, and its line.
// Without a name: the folder in which that place or store keeps the files of this card. When that is not there yet, as nothing was saved in it, the store itself.
export type ExploreFind = { job: string; place: string; name?: string };
export type ExploreFound = { path: string; entry?: ExploreEntry };
// The answer of POST /api/explore/about, for the window with the properties.
export type ExploreAbout = { entry: ExploreEntry; files: number | null; folders: number | null; bytes: number | null; made?: string; drive?: { name: string; total: number | null; free: number | null }; cards: ExploreCard[] };
// The answer of POST /api/explore/link, whose body is { paths }: for each the path on the disk, or in a cloud the address that opens it in a browser. Which clouds have one is in cloud-link.ts.
export type ExploreLinks = { texts: string[] };
// The body of POST /api/explore/store: this folder becomes a store, of these cards or of all.
export type ExploreSet = { path: string; role: ExploreRole; name: string; shared: boolean; cards: string[] };

// Moving and copying, see server/explore-moves.controller.ts. Files go one by one, as from a card: the page asks what there is to send and where to, and sends each. What is left for the program here are the folders themselves.
// The body of POST /api/explore/check is { paths, to }. It is asked on the PC of `paths` for what is sent, and on the PC of `to` for where it goes; both at once when that is the same one.
export type ExploreCheck = { items: ExploreItem[]; folders: ExploreFolder[]; goal?: ExploreGoal };
// rel: the folders below `to` that it goes into, as it lay in a chosen folder; empty when it was chosen itself. of: the path of that folder. here: it lies there already. there: another one with its name does.
export type ExploreItem = { entry: ExploreEntry; rel: string; of?: string; here?: true; there?: { bytes: number | null; at: string } };
// A chosen folder. cards: those that keep files in it. swift: to move it there it only gets another path, and its files are not sent. store: it is one itself. no: why it stays, for each way.
export type ExploreFolder = { path: string; name: string; files: number; bytes: number; cards: ExploreCard[]; swift?: true; store?: ExploreEntry["store"]; no: Partial<Record<ExploreDo, string>> };
// no: why nothing can be put there. sub: of that folder in its store, empty at the top of it. homes: the folder of each card there, by its id. out: of a folder outside of the stores, why no backup file can go there, empty when it can; alone: the cards that would have no backup left in a store when these files are moved there.
export type ExploreGoal = { no: string; title: string; depot?: string; job?: string; store?: string; cloud?: ExploreCloud; sub: string; homes: Record<string, string>; free: number | null; out?: string; alone?: string[] };
// The body of POST /api/explore/carry: what becomes of the folders, once their files are there. Without `to`: those that are empty now are deleted.
export type ExploreCarry = { paths: string[]; to?: string; move: boolean };

// The answer of POST /api/explore/undo/marks, whose body is { paths, files: { job, name }[] }, see lib/explore-undo.ts.
export type ExploreMarks = { marks: string[]; lies: string[][] };

// What lies outside of the stores, for an administrator who turned that on: the bodies of POST /api/explore/free/check, begin, task and stop, see server/explore-free.controller.ts.
// here: it lies in that folder already; there: something else with its name does; bin: all of them would go to the Recycle Bin of Windows.
export type FreeAct = "move" | "copy" | "delete";
export type FreeItem = { path: string; name: string; folder: boolean; bytes: number | null; files: number | null; no?: string; here?: true; there?: { folder: boolean; bytes: number | null; at: string } };
export type FreeCheck = { items: FreeItem[]; goal?: { no: string; title: string; free: number | null }; bin?: boolean };
export type FreeWish = { act: FreeAct; paths: string[]; to?: string; over?: boolean; forever?: boolean };
// Files and folders that are dropped on the page from outside of the browser: the bodies of POST /api/explore/free/put/check and begin, see lib/explore-put.ts. dirs: the folders below `to`, each after the one it lies in, and "" first; files: the number of the folder, the name, the size and when it was changed.
// there, no: the numbers of the files that have another one of their name there, and of those that cannot go there.
export type PutWish = { to: string; dirs: string[]; files: [dir: number, name: string, size: number, at: number][] };
export type PutCheck = { goal: { no: string; title: string; free: number | null }; there: number[]; no: [n: number, why: string][] };
export type PutState = { has: number; busy?: true; now?: "done" | "replaced" | "skipped" | "failed"; why?: string }; // has: bytes that were taken; now: how it ended
export type PutEnd = { done: number; replaced: number; skipped: number; folders: number; whys: string[] };
export type FreeTask = { id: string; ended?: true; stopped?: true; share: number; of: number; done: number; skipped: number; replaced: number; failed: number; whys: string[] };

// The body of POST /api/explore/compare, see lib/explore-compare.ts: two backup files of one PC, the older one first. after: the number that came with `next`. While it is still at work it answers with { seen }, the files it has gone through: then it is asked again.
export type CompareKind = "added" | "changed" | "gone";
export type CompareAsk = { old: string; now: string; kind?: CompareKind; sort?: "name" | "size"; word?: string; after?: number };
export type CompareSum = { files: number; bytes: number }; // bytes: of what changed by how much it grew, below 0 when it shrank; of what went always below 0
export type CompareLine = { way: string; kind: CompareKind; before?: { bytes: number; at?: string }; after?: { bytes: number; at?: string }; by?: "date" }; // by: of the same size, and only its date tells that it changed
export type CompareSide = { entry: ExploreEntry; files: number; bytes: number };
// What is in a backup file. kinds: the endings of the names, the most frequent first; more: there are others.
export type ExploreInside = { files: number; kinds: string[]; more?: true };
// shut: folders and files that could not be read, which are in none of the lists; sizes: one of them is a folder in a cloud, where nothing but the sizes can be compared.
export type Compared = { old: CompareSide; now: CompareSide; sums: Record<CompareKind | "same", CompareSum>; shut?: number; sizes?: true; lines: CompareLine[]; total: number; next?: number };
