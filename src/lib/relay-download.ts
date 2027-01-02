import { randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { isIP, isIPv4, type Socket } from "node:net";
import { networkInterfaces } from "node:os";
import { Readable } from "node:stream";
import { FIXED } from "./fixed";
import { fetchIt, grantPhone, stopPieces } from "./download";
import { zipOf } from "./explore-path";
import { zipFile } from "./explore-zip";
import { addresses, isOpen } from "./login";
import { through } from "./pcs";
import { ownOn, outOn } from "./phone-way";
import { phoneFile } from "./relay-files";
import { target, Unavailable } from "./relay-pcs";
import { sealedSize, sealStream } from "./sealed-stream";
import { virtualId } from "./relay-virtual";
import type { Data } from "./store";

const local = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/;
type File = Awaited<ReturnType<typeof phoneFile>>;
type Ticket = { file: File; peer?: string; until: number; allowed: () => boolean; key?: string }; // key: of a phone of the IP way, for which the file is sealed
const tickets = new Map<string, Ticket>();

// What was not fetched is not kept ready any longer.
function drop(file: File, peer?: string) {
  if (peer) void through(peer, "admin", "POST", "/api/jobs/download/" + file.pass + "/stop", {}).catch(() => {});
  else stopPieces(file.pass);
}

// Keep the worker's pass inside the existing PC connection.
async function* pieces(peer: string, pass: string) {
  const path = "/api/jobs/download/" + pass;
  let done = false;
  try {
    for (;;) {
      const { status, body } = await through(peer, "admin", "POST", path + "/next", {});
      if (status !== 200 || !body) throw Error();
      const { data } = body as { data?: string };
      if (!data) { done = true; return; }
      yield Buffer.from(data, "base64");
    }
  } finally {
    if (!done) await through(peer, "admin", "POST", path + "/stop", {}).catch(() => {});
  }
}

// One file out of a backup zip, by the path that the explorer calls it.
export const phonePick = async (path: string) => grantPhone(await zipFile(path));

async function fromPeer(peer: string, which: { fid: string } | { path: string }) {
  const { status, body } = await through(peer, "admin", "POST", "/api/jobs/phone-files", { body: { what: "download", ...which } }, "phone");
  const file = body as File;
  if (status !== 200 || !file || !uuid.test(file.pass) || !Number.isSafeInteger(file.size) || file.size < 0 ||
      typeof file.name !== "string" || !file.name || /[\\/:\0\r\n]/.test(file.name)) throw Error();
  return file;
}

export async function phoneDownload(d: Data, request: Record<string, unknown>, allowed: () => boolean) {
  const { pc, fid, path } = request, inner = typeof path === "string" && !!zipOf(path)?.way;
  if (!d.notify?.phone?.files) throw new Unavailable("폰에서 파일 관리 꺼짐");
  if (!isOpen()) throw new Unavailable("대시보드의 다른 기기 접속 꺼짐");
  if (request.page !== 1 || typeof pc !== "string" || !pc || (path === undefined ? typeof fid !== "string" || !/^[\w-]{43}$/.test(fid) : !inner || fid !== undefined) ||
      Object.keys(request).some(k => !["v", "kind", "what", "at", "page", "pc", "fid", "path"].includes(k))) throw Error();
  const origins = homeOrigins(addresses());
  if (!origins.length) throw new Unavailable("같은 와이파이에서만 가능");
  if (virtualId(pc)) throw new Unavailable("내려받기 불가");
  let peer: string | undefined;
  try { peer = target(d, pc); } catch { throw new Unavailable("PC 꺼짐"); }
  const which: { path: string } | { fid: string } = inner ? { path: String(path) } : { fid: String(fid) };
  const file = await (peer ? fromPeer(peer, which) : "path" in which ? phonePick(which.path) : phoneFile(d, which.fid)).catch(() => { throw new Unavailable("내려받기 불가"); });
  if (!allowed() || !isOpen()) { drop(file, peer); throw Error(); }
  const pass = randomUUID();
  tickets.set(pass, { file, peer, until: Date.now() + FIXED.relayPass, allowed });
  setTimeout(() => {
    if (tickets.delete(pass)) drop(file, peer);
  }, FIXED.relayPass).unref();
  const { name, size, sha256 } = file;
  return { page: 1, pages: 1, total: 1, data: { pass, name, size, addresses: origins,
    ...(sha256 && /^[a-f0-9]{64}$/.test(sha256) && { sha256 }) } };
}

export function sealDownload(data: { pass: string; addresses?: string[]; sealed?: true }, key: string, d?: Data) {
  const ticket = tickets.get(data.pass);
  if (!ticket) throw Error();
  ticket.key = key;
  data.sealed = true;
  if (data.addresses) data.addresses = withOwn(d, data.addresses);
}

export const homeOrigins = (all: string[]) => all.filter(url => local.test(new URL(url).hostname));
// The address that somebody wrote down for phones, as the one of the router: none when it cannot be one.
export function readOwn(typed: unknown) {
  const [, ip = "", port = ""] = /^(\d{1,3}(?:\.\d{1,3}){3}):(\d{1,5})$/.exec(String(typed).trim()) ?? [], first = Number(ip.split(".")[0]);
  return isIPv4(ip) && first > 0 && first !== 127 && first < 224 && +port > 0 && +port < 65536 ? `${ip}:${Number(port)}` : undefined;
}
// All addresses for a phone that comes here itself. Those at home first, which are quicker.
export function withOwn(d: Data | undefined, urls: string[]) {
  const way = d?.notify?.phone, own = ownOn(way) ? "http://" + way!.ip!.own : undefined;
  // With the way at home off, a phone that is at home still gets in by the port for phones alone: not every router leads back to its own address.
  const near = way?.ip?.on ? urls : own && outOn(way) && way?.port ? urls.map((url) => url.replace(/:\d+$/, ":" + way.port)) : [];
  return [...new Set([...near, ...(own ? [own] : []), ...(way?.web?.on ? [way.web.url] : [])])];
}
// Lines that came in by the port for phones alone: see phone-door.ts.
const byDoor = new WeakSet<Socket>();
export const comesByDoor = (socket: Socket) => void byDoor.add(socket);
// From outside only what is sealed.
export const mayCome = (socket: Socket, sealed: boolean) => byDoor.has(socket) ? sealed : inSameNet(socket.remoteAddress, socket.localAddress);
export const cameByDoor = (socket: Socket) => byDoor.has(socket);
// Who is slowed down for wrong tries. Behind a tunnel or a proxy all have one address: then what that says counts. It is not believed for anything else.
export function triedBy({ socket, headers }: IncomingMessage) {
  const near = socket.remoteAddress?.replace(/^::ffff:/, "") ?? "", said = String(headers["cf-connecting-ip"] ?? headers["x-forwarded-for"] ?? "").split(",").at(-1)!.trim();
  return byDoor.has(socket) && (/^127\.|^::1$/.test(near) || local.test(near)) && isIP(said) ? " " + said : "";
}
// Whether a device is in the same network as the address that it called.
export function inSameNet(remote?: string, here?: string) {
  const ip = remote?.replace(/^::ffff:/, ""), host = here?.replace(/^::ffff:/, "");
  if (!ip || !host || !local.test(ip) || !local.test(host)) return false;
  const net = Object.values(networkInterfaces()).flat().find(n => n?.address === host && !n.internal);
  const a = ip.split("."), b = host.split(".");
  return !!net && net.netmask.split(".").every((mask, i) => ((+a[i] ^ +b[i]) & +mask) === 0);
}

// Use the actual socket, never a forwarded address. The public pass cannot
// fetch a browser download or be used for the worker's piece operations.
export function takePhoneDownload(path: string, socket: Socket) {
  const pass = /^\/api\/jobs\/download\/([\da-f-]{36})$/.exec(path)?.[1];
  const ticket = pass && tickets.get(pass);
  if (!pass || !ticket || !isOpen() || ticket.until <= Date.now() || !ticket.allowed()) return;
  if (!mayCome(socket, !!ticket.key)) return;
  tickets.delete(pass);
  const { file, peer, key } = ticket;
  const from = peer ? Readable.from(pieces(peer, file.pass), { objectMode: false }) : fetchIt(file.pass).from;
  return key ? { name: "file", size: sealedSize(file.size), from: Readable.from(sealStream(from, key, "ip-file:" + pass), { objectMode: false }) } : { name: file.name, size: file.size, from };
}

