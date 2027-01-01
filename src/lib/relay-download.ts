import { randomUUID } from "node:crypto";
import { networkInterfaces } from "node:os";
import { Readable } from "node:stream";
import { FIXED } from "./fixed";
import { fetchIt, stopPieces } from "./download";
import { addresses, isOpen } from "./login";
import { through } from "./pcs";
import { phoneFile } from "./relay-files";
import { target, Unavailable } from "./relay-pcs";
import { virtualId } from "./relay-virtual";
import type { Data } from "./store";

const local = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/;
type File = Awaited<ReturnType<typeof phoneFile>>;
type Ticket = { file: File; peer?: string; until: number; allowed: () => boolean };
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

async function fromPeer(peer: string, fid: string) {
  const { status, body } = await through(peer, "admin", "POST", "/api/jobs/phone-files", { body: { what: "download", fid } }, "phone");
  const file = body as File;
  if (status !== 200 || !file || !uuid.test(file.pass) || !Number.isSafeInteger(file.size) || file.size < 0 ||
      typeof file.name !== "string" || !file.name || /[\\/:\0\r\n]/.test(file.name)) throw Error();
  return file;
}

export async function phoneDownload(d: Data, request: Record<string, unknown>, allowed: () => boolean) {
  const { pc, fid } = request;
  if (!d.notify?.phone?.files) throw new Unavailable("폰에서 파일 관리 꺼짐");
  if (!isOpen()) throw new Unavailable("대시보드의 다른 기기 접속 꺼짐");
  if (request.page !== 1 || typeof pc !== "string" || !pc || typeof fid !== "string" || !/^[\w-]{43}$/.test(fid) ||
      Object.keys(request).some(k => !["v", "kind", "what", "at", "page", "pc", "fid"].includes(k))) throw Error();
  const origins = addresses().filter(url => local.test(new URL(url).hostname));
  if (!origins.length) throw new Unavailable("같은 와이파이에서만 가능");
  if (virtualId(pc)) throw new Unavailable("내려받기 불가");
  let peer: string | undefined;
  try { peer = target(d, pc); } catch { throw new Unavailable("PC 꺼짐"); }
  const file = await (peer ? fromPeer(peer, fid) : phoneFile(d, fid)).catch(() => { throw new Unavailable("내려받기 불가"); });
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

// Use the actual socket, never a forwarded address. The public pass cannot
// fetch a browser download or be used for the worker's piece operations.
export function takePhoneDownload(path: string, remote?: string, here?: string) {
  const pass = /^\/api\/jobs\/download\/([\da-f-]{36})$/.exec(path)?.[1];
  const ticket = pass && tickets.get(pass);
  if (!pass || !ticket || !isOpen() || ticket.until <= Date.now() || !ticket.allowed()) return;
  const ip = remote?.replace(/^::ffff:/, ""), host = here?.replace(/^::ffff:/, "");
  if (!ip || !host || !local.test(ip) || !local.test(host)) return;
  const net = Object.values(networkInterfaces()).flat().find(n => n?.address === host && !n.internal);
  const a = ip.split("."), b = host.split(".");
  if (!net || !net.netmask.split(".").every((mask, i) => ((+a[i] ^ +b[i]) & +mask) === 0)) return;
  tickets.delete(pass);
  const { file, peer } = ticket;
  const from = peer ? Readable.from(pieces(peer, file.pass), { objectMode: false }) : fetchIt(file.pass).from;
  return { name: file.name, size: file.size, from };
}

