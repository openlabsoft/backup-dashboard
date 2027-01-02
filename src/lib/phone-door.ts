import http from "node:http";
import { pipeline } from "node:stream/promises";
import { isOpen } from "./login";
import { warn } from "./log";
import { outOn } from "./phone-way";
import { comesByDoor, takePhoneDownload } from "./relay-download";
import { takePhoneIp } from "./relay-ip";
import { takePhoneSend } from "./relay-send";
import { read, shared } from "./store";

// A port of its own for phones that come from outside, through the router. Only what a phone says with its key is heard here: the dashboard, its sign-in and all else of it are not behind it.
// The port of the dashboard itself keeps taking phones of the same network only.
const LATE = 15_000, AGAIN = 60_000, MOST = 200; // a stranger does not hold a line for long
let door: { server: http.Server; port: number } | undefined, wrong = false, line: Promise<unknown> = Promise.resolve(), timer: NodeJS.Timeout | undefined;

const handle = (req: http.IncomingMessage, res: http.ServerResponse) => {
  comesByDoor(req.socket);
  res.on("error", () => {});
  const where = (req.url ?? "").split("?")[0];
  if (!where.startsWith("/api/phone-send/")) {
    const slow = setTimeout(() => { if (!req.complete) req.destroy(); }, LATE).unref();
    res.once("close", () => clearTimeout(slow));
  }
  try {
    if (takePhoneSend(req, res) || takePhoneIp(req, res)) return;
    const file = req.method === "GET" ? takePhoneDownload(where, req.socket) : undefined;
    if (file) {
      res.writeHead(200, { "content-type": "application/octet-stream", "content-length": file.size, "cache-control": "no-store" });
      return void pipeline(file.from, res).catch(() => res.destroy());
    }
  } catch (e) { warn("phone port:", (e as Error).message); }
  res.writeHead(404, { "content-length": 0, connection: "close" }).end();
};

const listen = (port: number) => new Promise<http.Server>((done, no) => {
  const server = http.createServer({ headersTimeout: LATE, requestTimeout: 0 }, handle); // a large file of a phone takes its time
  server.maxConnections = MOST;
  server.unref(); // the dashboard itself keeps the program running
  server.once("error", no).listen(port, "0.0.0.0", () => { server.off("error", no).on("error", (e) => warn("phone port:", e.message)); done(server); });
});
function shut() {
  door?.server.close();
  door?.server.closeAllConnections();
  door = undefined;
}
const inLine = <T>(work: () => Promise<T>) => { const mine = line.then(work); line = mine.catch(() => {}); return mine; };

export const doorState = (): "open" | "closed" | "taken" => (door ? "open" : wrong ? "taken" : "closed");
export const firstPort = () => Math.min(65535, Number(process.env.PORT) + 1);

// Another port, or the first one: taken before it is written down, so that none is shown that is not open.
export const tryDoor = (port: number | undefined) => inLine(async () => {
  if (port !== undefined && door?.port === port) return port;
  const own = Number(process.env.PORT), some = port === undefined ? Array.from({ length: 20 }, (_, i) => own + 1 + i).filter((one) => one <= 65535) : [port];
  for (const one of some) {
    const server = await listen(one).catch(() => undefined);
    if (!server) continue;
    shut();
    door = { server, port: one };
    wrong = false;
    return one;
  }
  throw new Error(port === undefined ? "빈 포트를 찾지 못함" : `포트 ${port}을 열지 못함. 다른 번호 필요`);
});

// As the settings say. A port that another program has is tried again.
export const settleDoor = () => inLine(async () => {
  const way = (await read()).notify?.phone, port = outOn(way) && isOpen() ? way?.port ?? firstPort() : undefined, before = doorState();
  if (port === undefined) { shut(); wrong = false; }
  else if (door?.port !== port) {
    shut();
    const server = await listen(port).catch((e: NodeJS.ErrnoException) => { if (!wrong) warn(`phone port ${port} not opened:`, e.code); });
    wrong = !server;
    if (server) door = { server, port };
  }
  if (doorState() !== before) shared.changed?.();
});
export function startDoor() {
  void settleDoor().catch((e: Error) => warn("phone port:", e.message));
  timer ??= setInterval(() => void settleDoor().catch((e: Error) => warn("phone port:", e.message)), AGAIN).unref();
}