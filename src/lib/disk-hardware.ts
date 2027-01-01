import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { exec } from "./exec";
import { isAway, viaOf } from "./held";
import { placesOf, STORE_PLACE } from "./places";
import { system, windows } from "./platform";
import { type Seat, seatsTold } from "./seats";
import { alsoOf } from "./steps";
import { shared } from "./store";
import type { Job, Sits } from "./types";

// On which real disk a folder lies: C: and D: can be two parts of one disk, and both are gone with it. Only looks. Whatever is not sure stays unknown.
const KEEP = 60 * 60 * 1000, SOON = 60 * 1000; // ms until it is looked at again: usually, and when the folder or its disk was not there
const MANY = 1000;

// ---- Windows

// Only single quotes: double ones do not get through unharmed.
const ASK = ["[Console]::OutputEncoding=[Text.Encoding]::UTF8; $t=[char]9",
  "Get-CimInstance Win32_DiskDrive | ForEach-Object { 'D',$_.Index,$_.Model -join $t }",
  "Get-CimInstance Win32_LogicalDiskToPartition | ForEach-Object { 'P',$_.Antecedent.DeviceID,$_.Dependent.DeviceID -join $t }",
  "Get-CimInstance Win32_LogicalDisk | ForEach-Object { 'L',$_.DeviceID,$_.DriveType,$_.ProviderName -join $t }", "exit 0"].join("; ");
let letters: { at: number; value: Promise<Map<string, Seat>> } | undefined;
// Asked once for all folders.
function lettersNow(missing?: string) {
  const old = !letters || Date.now() - letters.at > KEEP;
  const ask = () => (letters = { at: Date.now(), value: exec("powershell.exe", ["-NoProfile", "-Command", ASK], { timeout: 60_000 }).then(({ code, output }) => (code === 0 ? seatsTold(output) : new Map<string, Seat>()), () => new Map<string, Seat>()) }).value;
  if (old) return ask();
  // A disk that was plugged in since.
  return letters!.value.then((all) => (missing && !all.has(missing) && Date.now() - letters!.at > SOON ? ask() : all));
}

const here = (host: string) => host === "localhost" || host === "::1" || /^127\./.test(host) || host === os.hostname().toLowerCase() || host.split(".")[0] === os.hostname().toLowerCase()
  || Object.values(os.networkInterfaces()).some((all) => all?.some((one) => one.address === host));
// A computer by its name. Which disk of this one it would be cannot be told.
export function hostSeat(name: string, share?: string): Seat | undefined {
  const host = name.toLowerCase().replace(/^[^@]*@(?=.)/, "").replace(/@(ssl|\d+).*$/, "");
  return !host || host === "?" || host === "." || host.startsWith("wsl") || here(host) ? undefined : { host, ...(share && { share: share.toLowerCase() }) };
}
const shareSeat = (at: string) => { const its = /^[\\/]{2}([^\\/]+)[\\/]+([^\\/]+)/.exec(at); return its ? hostSeat(its[1], its[2]) : undefined; };

async function onWindows(at: string): Promise<Seat | undefined> {
  if (/^[\\/]{2}/.test(at)) return shareSeat(at);
  const letter = /^[a-z]:/i.exec(at)?.[0].toUpperCase();
  if (!letter) return;
  const seat = (await lettersNow(letter)).get(letter);
  if (seat && "host" in seat) return hostSeat(seat.host, seat.share);
  // Another disk can be shown inside a folder of this one.
  const [its, root] = await Promise.all([at, `${letter}\\`].map((one) => fs.stat(one).catch(() => null)));
  return its && root && its.dev === root.dev ? seat : undefined;
}

// ---- Linux

const NETWORK = /^(nfs4?|cifs|smb3?|smbfs|fuse\.sshfs|ceph|glusterfs|afs)$/, MADE_UP = /virtual|vbox|qemu|vmware|storage space/i;
const line = (file: string) => fs.readFile(file, "utf8").then((s) => s.trim(), () => "");
async function blocks(dir: string): Promise<{ name: string; virtual: boolean }[]> {
  const under = await fs.readdir(path.join(dir, "slaves")).catch(() => []);
  if (under.length) return (await Promise.all(under.map(async (name) => blocks(await fs.realpath(`/sys/class/block/${name}`))))).flat();
  if (await line(path.join(dir, "partition"))) return blocks(path.dirname(dir));
  const name = path.basename(dir);
  return /^(loop|ram|zram|nbd|dm-|md)/.test(name) ? [] : [{ name, virtual: /^x?vd/.test(name) || MADE_UP.test(`${await line(path.join(dir, "device/vendor"))} ${await line(path.join(dir, "device/model"))}`) }];
}
const plain = (text: string) => text.replace(/\\(\d{3})/g, (_, n: string) => String.fromCharCode(parseInt(n, 8)));
async function onLinux(at: string): Promise<Seat | undefined> {
  const mounts = (await line("/proc/self/mountinfo")).split("\n").map((row) => { const [left, right = ""] = row.split(" - "), [, , dev, , point = ""] = left.split(" "), [type, source = ""] = right.split(" "); return { dev, point: plain(point), type, source: plain(source) }; });
  let its: (typeof mounts)[number] | undefined;
  for (const one of mounts) if ((at === one.point || at.startsWith(one.point.replace(/\/?$/, "/"))) && one.point.length >= (its?.point.length ?? 0)) its = one;
  if (!its) return;
  if (NETWORK.test(its.type)) return its.source.startsWith("//") ? shareSeat(its.source) : hostSeat(its.source.split(":")[0], its.source.split(":")[1]);
  const dir = await fs.realpath(`/sys/dev/block/${its.dev}`).catch(async () => (its.source.startsWith("/dev/") ? fs.realpath(`/sys/class/block/${path.basename(await fs.realpath(its.source))}`) : ""));
  const found = dir ? await blocks(dir) : [];
  return found.length ? { disks: [...new Set(found.map((one) => one.name))], ...(found.some((one) => one.virtual) && { virtual: true as const }) } : undefined;
}

// ---- Mac

async function onMac(at: string): Promise<Seat | undefined> {
  const from = /^(.+?)\s+\d+\s+\d+\s+\d+\s+\d+%/m.exec((await exec("df", ["-P", at], { timeout: 20_000 })).output)?.[1];
  if (!from) return;
  if (from.startsWith("//")) return shareSeat(from);
  if (!from.startsWith("/dev/")) return from.includes(":") ? hostSeat(from.split(":")[0], from.split(":")[1]) : undefined;
  const { output } = await exec("diskutil", ["info", from], { timeout: 20_000 });
  const stores = [...output.matchAll(/^\s*APFS Physical Store:\s*(disk\d+)/gm)].map((m) => m[1]), whole = /^\s*Part of Whole:\s*(disk\d+)/m.exec(output)?.[1];
  const disks = stores.length ? [...new Set(stores)] : whole ? [whole] : [];
  return disks.length && !/^\s*Protocol:\s*Disk Image/m.test(output) ? { disks } : undefined;
}

// ---- All of them

// The nearest folder that is there, with all links followed.
async function nearest(at: string): Promise<string | undefined> {
  for (let p = at; ; p = path.dirname(p)) {
    const real = await fs.realpath(p).catch(() => undefined);
    if (real || path.dirname(p) === p) return real;
  }
}
export async function seatOf(at: string): Promise<Seat | undefined> {
  if (windows && /^[\\/]{2}/.test(at)) return shareSeat(at); // without waiting for a computer that is off
  const real = await nearest(at);
  if (windows) return onWindows(real ?? at);
  return real ? (system === "mac" ? onMac : onLinux)(real) : undefined;
}

type Known = { at: number; busy: boolean; seat?: Seat };
const known = new Map<string, Known>();
// What is known now. It is looked at in the background and never waited for.
function seatNow(at: string): Seat | undefined {
  let its = known.get(at);
  if (!its) {
    if (known.size >= MANY) known.clear();
    known.set(at, its = { at: 0, busy: false });
  }
  const mine = its;
  if (!mine.busy && Date.now() - mine.at > (mine.seat ? KEEP : SOON)) {
    mine.busy = true;
    const before = JSON.stringify(mine.seat);
    void seatOf(at).catch(() => undefined).then((seat) => {
      Object.assign(mine, { seat, busy: false, at: Date.now() });
      if (JSON.stringify(seat) !== before) shared.changed?.();
    });
  }
  return mine.seat;
}

const pair = (a: Seat | undefined, b: Seat | undefined): Sits => {
  if (!a || !b) return "unknown";
  if ("host" in a || "host" in b) return !("host" in a && "host" in b) || a.host !== b.host ? "away" : a.share && a.share === b.share ? "same" : "unknown";
  return a.disks.some((one) => b.disks.includes(one)) ? "same" : a.virtual || b.virtual ? "unknown" : "other";
};
// One of the originals on the same disk is enough: that one would be gone.
export function relate(originals: (Seat | undefined)[], backup: Seat | undefined): Sits {
  const all = originals.map((one) => pair(one, backup));
  return all.includes("same") ? "same" : !all.length || all.includes("unknown") ? "unknown" : all.every((one) => one === "away") ? "away" : "other";
}

// Where each folder that a card saves to lies, next to its original. By the id of its line on the card, see lying.ts.
export function sitsOf(job: Job): Record<string, Sits> | undefined {
  if (job.draft) return;
  const originals = isAway(job) ? [viaOf(job) === "ssh" && job.host ? hostSeat(job.host) : undefined] : [job.source, ...alsoOf(job)].map((at) => (at ? seatNow(at) : undefined));
  const folders = [...placesOf(job).filter((p) => !p.drive).map(({ id, dest }) => [id, dest] as const), ...(job.stores ?? []).map(({ id, dest }) => [`${STORE_PLACE}${id}`, dest] as const)];
  return Object.fromEntries(folders.filter(([, dest]) => dest).map(([id, dest]) => [id, relate(originals, seatNow(dest))]));
}
