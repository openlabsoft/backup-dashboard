import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { always } from "./cancel";
import { docker } from "./docker";
import { kindOf, limitBox, sayIn, startBox, stateOf, stopBox, Undone } from "./drill-box";
import type { BoxLive, Boxed } from "./drill-kinds";
import { type Live, RECIPES, SERVE } from "./drill-recipes";
import { log, mask } from "./log";
import { dataDir } from "./store";

// A container that a test left, switched on so that somebody can look into its program. It still has no network and no port of its own, so nothing in it reaches anybody: no mail, no webhook, no mirror.
// Instead this dashboard listens on this PC alone (127.0.0.1), and hands each connection on through the command of Docker, to the program inside.
type One = { state: "starts" | "on"; kind?: Boxed; server?: net.Server; socks: Set<net.Socket>; port?: number; accounts?: string[] };
const all = new Map<string, One>(), wrong = new Map<string, string>(), turns = new Map<string, Promise<unknown>>();
const MOST = 48; // connections at once
const START = 90_000; // ms until a program has to answer
const list = path.join(dataDir, "drill-live"); // the names of those that are on, for the next start of the dashboard

const HOME = "127.0.0.1";
function listen(name: string, line: string[], one: One, port: number): Promise<number> {
  const server = net.createServer({ allowHalfOpen: true }, (sock) => {
    if (one.socks.size >= MOST) return void sock.destroy();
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
    server.listen({ host: HOME, port, exclusive: true }, () => { one.server = server; server.on("error", console.error); done((server.address() as net.AddressInfo).port); });
  });
}
function shut(one?: One) {
  one?.server?.close();
  for (const sock of one?.socks ?? []) sock.destroy();
}
const remember = () => fs.writeFile(list, [...all.keys()].join("\n")).catch(console.error);

// One after the other for each container.
function inTurn<T>(name: string, work: () => Promise<T>): Promise<T> {
  const mine = (turns.get(name) ?? Promise.resolve()).catch(() => {}).then(() => always(work));
  turns.set(name, mine);
  void mine.catch(() => {}).finally(() => { if (turns.get(name) === mine) turns.delete(name); });
  return mine;
}
const accountsIn = async (name: string) => (await sayIn(name, "cat /bd/accounts 2> /dev/null; true")).split("\n").map((one) => one.trim()).filter(Boolean).slice(0, 5);
const OLD = "이전 버전에서 남긴 것이라 켤 수 없음. 다시 테스트하면 가능", NOBODY = "비밀번호로 로그인할 수 있는 계정이 백업에 없음";

async function begin(name: string, one: One) {
  const kind = await kindOf(name);
  if (!kind) throw new Undone(OLD);
  one.kind = kind;
  await startBox(name);
  await limitBox(name);
  const { live } = RECIPES[kind];
  if (!live) return;
  if (await sayIn(name, `[ -e ${SERVE} ] && echo yes; true`) !== "yes") throw new Undone(OLD);
  if (kind === "perforce" && !(one.accounts = await accountsIn(name)).length) throw new Undone(NOBODY);
  const before = Number(await sayIn(name, "cat /bd/port 2> /dev/null; true"));
  const asked = Number.isInteger(before) && before > 1023 && before < 65536 ? before : 0;
  one.port = await listen(name, live.line, one, asked).catch(() => listen(name, live.line, one, 0));
  if (one.port !== before || !await answers(name, live)) {
    await sayIn(name, 'if [ -e /bd/pid ]; then kill "$(cat /bd/pid)" 2> /dev/null; for n in $(seq 60); do kill -0 "$(cat /bd/pid)" 2> /dev/null || break; sleep 0.5; done; fi; rm -f /bd/pid; echo "$1" > /bd/port', [String(one.port)]);
    await sayIn(name, `exec sh ${SERVE} "$1"`, [String(one.port)], true);
    for (const until = Date.now() + START; !await answers(name, live);) {
      if (Date.now() > until || all.get(name) !== one) throw new Error("프로그램이 켜지지 않음");
      await new Promise((done) => setTimeout(done, 1000));
    }
  }
}
const answers = (name: string, { good }: Live) => sayIn(name, good).then(() => true, (e) => { if (e instanceof Undone) throw e; return false; });

// Says so at once, and goes on by itself: how far it is tells liveBox.
export function turnBox(name: string, on: boolean): { ok: true } {
  const was = all.get(name);
  if (on === !!was) return { ok: true };
  wrong.delete(name);
  if (on) {
    const one: One = { state: "starts", socks: new Set() };
    all.set(name, one);
    void inTurn(name, async () => {
      try {
        if (all.get(name) !== one) return;
        await begin(name, one);
        one.state = "on";
        await remember();
        log(`restore drill: ${name} is on${one.port ? `, at ${HOME}:${one.port}` : ""}`);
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
  if (one?.state === "starts") return { state: "starts" };
  const state = await stateOf(name);
  if (!state) return { state: "gone" };
  if (state === "running" && one) return { state: "on", ...(one.port && { port: one.port }), ...(one.accounts?.length && { accounts: one.accounts }) };
  if (one && all.get(name) === one && state !== "running") { shut(one); all.delete(name); await remember(); } // somebody else switched it off, or Docker itself
  return { state: "off", ...(why && { why }) };
}
// Those that were on when the dashboard ended, as long as Docker kept them running.
export async function resumeBoxes() {
  const names = await fs.readFile(list, "utf8").then((text) => text.split("\n").filter(Boolean), () => []);
  for (const name of names) if (await stateOf(name).catch(() => "") === "running") turnBox(name, true);
  if (names.length && !all.size) await remember();
}
