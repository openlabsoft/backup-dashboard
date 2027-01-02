import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { always } from "./cancel";
import { dockSettings, homeAddress, isOpen, mayCome, noteFree, ownOf, portsOfOthers, saveDocking, setupOf, viewOf } from "./dock-settings";
import { docker } from "./docker";
import { cardIn, cardMark, kindOf, limitBox, mostHere, nameHeld, nextName, savedFor, sayIn, startBox, stateOf, stopBox, sweepBoxes, Undone } from "./drill-box";
import type { BoxLive, Boxed, DockSettings } from "./drill-kinds";
import { type Live, RECIPES, SERVE } from "./drill-recipes";
import { firewall } from "./firewall";
import { log, mask } from "./log";
import { dataDir } from "./store";

// A container that a test left, switched on so that somebody can look into its program. It still has no network and no port of its own, so nothing in it reaches anybody: no mail, no webhook, no mirror.
// Instead this dashboard listens on this PC alone (127.0.0.1), and hands each connection on through the command of Docker, to the program inside.
// When somebody wants it, other PCs in the same network at home get in as well, and nobody from elsewhere: see mayCome. The way out stays closed all the same.
type One = { state: "starts" | "on"; kind?: Boxed; server?: net.Server; socks: Set<net.Socket>; port?: number; accounts?: string[]; since: number; card?: string; host?: string; blocked?: boolean; looked?: number };
const all = new Map<string, One>(), wrong = new Map<string, string>(), turns = new Map<string, Promise<unknown>>(), again = new Set<string>(); // again: it goes off and on, as something about it was changed
const MOST = 48; // connections at once
const START = 90_000; // ms until a program has to answer
const list = path.join(dataDir, "drill-live"); // the names of those that are on and since when, for the next start of the dashboard

const HOME = "127.0.0.1";
function listen(name: string, line: string[], one: One, port: number, open: boolean): Promise<number> {
  const server = net.createServer({ allowHalfOpen: true }, (sock) => {
    if (!mayCome(sock.remoteAddress, open) || one.socks.size >= MOST) return void sock.destroy();
    one.socks.add(sock);
    const { file, args, env } = docker(["exec", "-i", name, ...line]);
    const child = spawn(file, args, { windowsHide: true, stdio: ["pipe", "pipe", "ignore"], env: { ...process.env, ...env } });
    child.on("error", () => sock.destroy());
    child.stdin.on("error", () => {});
    sock.on("error", () => {});
    sock.pipe(child.stdin);
    child.stdout.pipe(sock);
    sock.on("close", () => { one.socks.delete(sock); child.stdin.destroy(); setTimeout(() => child.kill(), 2000).unref(); });
  });
  return new Promise((done, no) => {
    server.once("error", no);
    server.listen({ host: open ? "0.0.0.0" : HOME, port, exclusive: true }, () => { one.server = server; server.on("error", console.error); done((server.address() as net.AddressInfo).port); });
  });
}
function shut(one?: One) {
  one?.server?.close();
  for (const sock of one?.socks ?? []) sock.destroy();
}
const remember = () => fs.writeFile(list, [...all].map(([name, { since }]) => `${name} ${since}`).join("\n")).catch(console.error);

// One after the other for each container.
function inTurn<T>(name: string, work: () => Promise<T>): Promise<T> {
  const mine = (turns.get(name) ?? Promise.resolve()).catch(() => {}).then(() => always(work));
  turns.set(name, mine);
  void mine.catch(() => {}).finally(() => { if (turns.get(name) === mine) turns.delete(name); });
  return mine;
}
const accountsIn = async (name: string) => (await sayIn(name, "cat /bd/accounts 2> /dev/null; true")).split("\n").map((one) => one.trim()).filter(Boolean).slice(0, 5);
const OLD = "이전 버전에서 남긴 것이라 켤 수 없음. 다시 테스트하면 가능", NOBODY = "비밀번호로 로그인할 수 있는 계정이 백업에 없음";

// goes: it was on already as the dashboard began. It stays as it is then, also when nobody ever said who may get in: what a newer version would do otherwise counts from the next time it is switched on.
async function begin(name: string, one: One, goes: boolean) {
  const kind = await kindOf(name);
  if (!kind) throw new Undone(OLD);
  one.kind = kind;
  one.card = await cardIn(name);
  await startBox(name);
  await limitBox(name);
  const { live } = RECIPES[kind];
  if (!live) return;
  if (await sayIn(name, `[ -e ${SERVE} ] && echo yes; true`) !== "yes") throw new Undone(OLD);
  if (kind === "perforce" && !(one.accounts = await accountsIn(name)).length) throw new Undone(NOBODY);
  const before = await sayIn(name, "cat /bd/port 2> /dev/null; true"), last = Number(before.split(":").at(-1));
  const settings = ownOf(await dockSettings(), one.card), wanted = settings.port, alone = goes && settings.open === undefined && (!before.includes(":") || before.startsWith(`${HOME}:`)), host = isOpen(settings) && !alone ? homeAddress() : undefined;
  if (wanted) {
    if (await isTaken(wanted)) throw new Undone(takenBy(wanted));
    one.port = await listen(name, live.line, one, wanted, !!host).catch(() => { throw new Undone(takenBy(wanted)); });
  } else {
    // As it was told before, see nextPort. One that goes on keeps what its links say.
    const asked = goes && Number.isInteger(last) && last > 1023 && last < 65536 && await isFree(last) ? last : await nextPort(one.card, kind) ?? 0;
    one.port = await listen(name, live.line, one, asked, !!host).catch(() => listen(name, live.line, one, 0, !!host));
    if ((await dockSettings()).free?.[one.card] !== one.port) await noteFree(one.card, one.port);
  }
  one.host = host;
  if (host) lookAtWall(one);
  const address = `${host ?? HOME}:${one.port}`; // the program writes it into its own links
  if (address !== before || !await answers(name, live)) {
    await sayIn(name, 'if [ -e /bd/pid ]; then kill "$(cat /bd/pid)" 2> /dev/null; for n in $(seq 60); do kill -0 "$(cat /bd/pid)" 2> /dev/null || break; sleep 0.5; done; fi; rm -f /bd/pid; echo "$1" > /bd/port; sed -i "s|$3|$4|" "$2"', [address, SERVE, "http://127.0.0.1:$1/", "http://$1/"]); // the script of an older version got the port alone
    await sayIn(name, `exec sh ${SERVE} "$1"`, [address], true);
    for (const until = Date.now() + START; !await answers(name, live);) {
      if (Date.now() > until || all.get(name) !== one) throw new Error("프로그램이 켜지지 않음");
      await new Promise((done) => setTimeout(done, 1000));
    }
  }
}
const answers = (name: string, { good }: Live) => sayIn(name, good).then(() => true, (e) => { if (e instanceof Undone) throw e; return false; });

// On Windows somebody else can be at a port of this PC alone, and it could be taken for all others all the same. So it is tried out.
const isTaken = (port: number) => new Promise<boolean>((done) => {
  const sock = net.connect({ host: HOME, port }), end = (is: boolean) => { sock.destroy(); done(is); };
  sock.setTimeout(1000, () => end(false));
  sock.once("connect", () => end(true)).once("error", () => end(false));
});
// Windows also keeps some for itself, where nobody answers and nobody gets in.
const isFree = async (port: number) => !await isTaken(port) && await new Promise<boolean>((done) => {
  const server = net.createServer().once("error", () => done(false));
  server.listen({ host: HOME, port, exclusive: true }, () => server.close(() => done(true)));
});
// The port a card takes by itself: always the same as long as nobody else is at it, and none that another card has.
const FROM: Partial<Record<Boxed, number>> = { gitea: 13000, perforce: 11666 };
let picks: Promise<unknown> = Promise.resolve();
function nextPort(mark: string, type: Boxed): Promise<number | undefined> {
  const pick = async () => {
    const kept = await dockSettings(), others = portsOfOthers(kept, mark), was = kept.free?.[mark], from = FROM[type];
    if (!from) return undefined;
    if (was && !others.has(was) && await isFree(was)) return was;
    for (let port = from; port < from + 1000; port++) if (!others.has(port) && await isFree(port)) { await noteFree(mark, port); return port; }
  };
  const mine = picks.then(pick);
  picks = mine.catch(() => {});
  return mine;
}
const takenBy = (port: number) => `이미 쓰는 포트라 켜지 않음: ${port}`;
function lookAtWall(one: One) {
  one.looked = Date.now();
  void firewall(undefined, one.port).then((is) => { one.blocked = is === false; }, () => {});
}

// Says so at once, and goes on by itself: how far it is tells liveBox.
export function turnBox(name: string, on: boolean, since = Date.now(), goes = false): { ok: true } {
  const was = all.get(name);
  if (on === !!was) return { ok: true };
  wrong.delete(name);
  if (on) {
    const one: One = { state: "starts", socks: new Set(), since };
    all.set(name, one);
    void inTurn(name, async () => {
      try {
        if (all.get(name) !== one) return;
        await begin(name, one, goes);
        one.state = "on";
        watchEnds();
        await remember();
        log(`restore drill: ${name} is on${one.port ? `, at ${one.host ?? HOME}:${one.port}` : ""}`);
      } catch (e) {
        shut(one);
        if (all.get(name) === one) { all.delete(name); wrong.set(name, mask((e as Error).message)); }
        await stopBox(name).catch(() => {});
      }
    });
  } else void offBox(name).catch((e: Error) => wrong.set(name, mask(e.message)));
  return { ok: true };
}
// Nobody gets to it any more, and its program ends by itself before the container does.
export function offBox(name: string): Promise<void> {
  const one = all.get(name);
  shut(one);
  all.delete(name);
  return inTurn(name, async () => { shut(one); await stopBox(name); await remember(); log(`restore drill: ${name} is off`); });
}
// before it is deleted
export async function forgetBox(name: string) {
  wrong.delete(name);
  if (all.has(name) || turns.has(name)) await offBox(name).catch(() => {});
}
export async function liveBox(name: string): Promise<BoxLive> {
  const one = all.get(name), why = wrong.get(name);
  if (one?.state === "starts" || (!one && again.has(name))) return { state: "starts" };
  const state = await stateOf(name);
  if (!state) return { state: "gone" };
  if (state === "running" && one) {
    const { off } = ownOf(await dockSettings(), one.card ?? "");
    if (one.host && one.blocked && Date.now() - (one.looked ?? 0) > 30_000) lookAtWall(one); // somebody may have let it through meanwhile
    return { state: "on", ...(one.port && { port: one.port }), ...(one.host && { host: one.host, ...(one.blocked && { blocked: true as const }) }), ...(off && { ends: new Date(one.since + off * HOUR).toISOString() }), ...(one.accounts?.length && { accounts: one.accounts }) };
  }
  if (one && all.get(name) === one && state !== "running") { shut(one); all.delete(name); await remember(); } // somebody else switched it off, or Docker itself
  return { state: "off", ...(why && { why }) };
}
// Those that were on when the dashboard ended, as long as Docker kept them running.
export async function resumeBoxes() {
  const names = await fs.readFile(list, "utf8").then((text) => text.split("\n").filter(Boolean), () => []);
  const settings = await dockSettings();
  for (const line of names) {
    const [name, at] = line.split(" "), since = Number(at) || Date.now();
    if (await stateOf(name).catch(() => "") !== "running") continue;
    const { off } = ownOf(settings, await cardIn(name));
    if (off && since + off * HOUR <= Date.now()) await offBox(name).catch(console.error); else turnBox(name, true, since, true);
  }
  if (names.length && !all.size) await remember();
}

// ---- How they are switched on ----

const HOUR = 3600_000;
let ends: NodeJS.Timeout | undefined;
// Those that were on for as long as was chosen go off. They are only switched off, and can be switched on again.
const watchEnds = () => { ends ??= setInterval(() => void endDue().catch(console.error), 30_000).unref(); };
export async function endDue(at = Date.now()) {
  if (!all.size) { clearInterval(ends); ends = undefined; return; }
  const settings = await dockSettings();
  for (const [name, { since, state, card = "" }] of all) { const { off } = ownOf(settings, card); if (off && state === "on" && since + off * HOUR <= at) await offBox(name); }
}
// Something else is at the port of that card, and not what it left itself.
const blocks = async (mark: string, port?: number) => !!port && ![...all.values()].some((one) => one.card === mark && one.port === port) && isTaken(port);
export async function lookDocking(card: string, type?: Boxed): Promise<DockSettings> {
  return shownFor(card, type, await mostHere());
}
async function shownFor(card: string, type?: Boxed, most?: DockSettings["most"]): Promise<DockSettings> {
  const mark = cardMark(card), view = viewOf(await dockSettings(), mark, most), [taken, held, auto, saved] = await Promise.all([blocks(mark, view.port), !!view.name && nameHeld(view.name, card).catch(() => false), type && nextName(card).catch(() => undefined), savedFor(mark).catch(() => undefined)]), its = [...all.values()].find((one) => one.card === mark && one.port), now = its?.port, host = its?.host ?? homeAddress(), next = now || !type ? undefined : await nextPort(mark, type).catch(() => undefined);
  return { ...view, ...(taken && { taken }), ...(held && { held }), ...(auto && { auto }), ...(saved && { saved }), ...(now && { now }), ...(next && { next }), ...(type && host && { host }), ...(its?.state === "on" && { on: true as const, ...(its.blocked && { blocked: true as const }) }) };
}
// What that card has on follows at once. With another address it goes off and on again for that.
export async function setDocking(card: string, body: Record<string, unknown>, type?: Boxed): Promise<DockSettings> {
  const mark = cardMark(card), most = await mostHere(), set = setupOf(body, most), before = ownOf(await dockSettings(), mark);
  await saveDocking(mark, set);
  const now = ownOf(await dockSettings(), mark), moved = isOpen(now) !== isOpen(before), other = (now.port || 0) !== (before.port || 0);
  if (set.image === false) await sweepBoxes().catch(console.error);
  const shown = await shownFor(card, type, most);
  for (const [name, one] of [...all]) if (one.card === mark) { // one that only begins reads them a moment later
    if ((one.port || one.state === "starts") && (moved || (other && one.port !== now.port))) {
      again.add(name);
      void offBox(name).then(() => { turnBox(name, true, one.since); }, (e: Error) => wrong.set(name, mask(e.message))).finally(() => again.delete(name));
    } else if (set.memory || set.cpus) void inTurn(name, () => limitBox(name)).catch(console.error);
  }
  return shown;
}
