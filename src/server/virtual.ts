import { WRONG } from "../lib/keep";
import { isAll, mayDeleteAll } from "./delete-all";
import { listMessages } from "../lib/list-parts";
import { Body, Controller, Get, HttpCode, Post, Req } from "@nestjs/common";
import type { NextFunction, Request, Response } from "express";
import type { WebSocket } from "ws";
import { everything } from "../lib/board";
import { FIXED } from "../lib/fixed";
import { member } from "../lib/login";
import { cut } from "../lib/news";
import { NO_PHONE } from "../lib/notify-phone";
import { speaker } from "../lib/notify-words";
import { PAGE } from "../lib/pages";
import { sayer } from "../lib/say";
import { read, update } from "../lib/store";
import { running } from "../lib/version";
import { answer, isVirtual } from "../lib/virtual/answer";
import { Board, lookCards } from "../lib/virtual/board";
import { addCards, addPcs, begin, clear, connect, make, runAll, setEnds } from "../lib/virtual/run";
import { relayVirtual } from "../lib/relay";
import { stir, World } from "../lib/virtual/world";
import type { JobView } from "../lib/types";
import { type Ends, OURS } from "../lib/virtual-id";
import { LISTS, type Lists, MANY, type Scene, tooBig, TROUBLES } from "../lib/virtual-scene";

// Developer mode: virtual PCs, backup cards, disks and restore drills to try the dashboard out with. This is where the program meets them. Each administrator has a world of its own, only in memory, only while developer mode is on, and only the pages of that administrator are told of it.
// Whether something is virtual is decided here, by its id, before any of the real ways is taken: a request about something virtual never gets to the settings, a disk, a cloud, a notice or another PC, and what really is there never gets to this.
// holds: the cards it shows, and what it was told of them.
type Page = { socket: WebSocket; at: number; holds: string[]; told: Map<string, JobView | null> };
type Owner = { id: string; world: World; board: Board; name: string; pages: Set<Page>; soon?: NodeJS.Timeout; expires?: number; next: number; turn: number };
const owners = new Map<string, Owner>(); // by the id of the administrator

let version: number | null = null;
void running.then((v) => { version = v?.number ?? null; });
const SOON = 50, LATEST = 1000, SHARE = 10; // ms, and what part of the time: as in live.gateway.ts
const HOLDS = 400, LONG = 20_000; // cards one page can hold, and letters of its message
const FULL = 16 * 1024 * 1024; // bytes on their way to a page

const real = () => { const { pcs, depots = {} } = everything(); return { list: pcs?.list ?? [], depots }; };
let off = new Set<string>();
let enabling: Owner | undefined;
const taken = (owner: Owner) => !!enabling && enabling !== owner || [...owners.values()].some(other => other !== owner && other.world.phone);
function ownerOf({ id, name }: { id: string; name: string }): Owner {
  let owner = owners.get(id);
  if (!owner) {
    const mine: Owner = owner = { id, world: new World(), board: new Board(() => version), name, pages: new Set(), next: 0, turn: 0 };
    mine.world.phone = !off.has(id) && !taken(mine);
    begin(mine.world, name, real);
    mine.world.told = () => { relayVirtual(mine.world); mine.soon ??= setTimeout(() => tell(mine), Math.max(SOON, mine.next - Date.now())); };
    owners.set(id, mine);
  }
  return owner;
}
export async function mayOwn(id: string | undefined) { return !!id && !!(await read()).dev; }

function tell(owner: Owner, fresh?: Page) {
  if (!fresh) { clearTimeout(owner.soon); owner.soon = undefined; }
  const { board, pages, world } = owner, began = Date.now();
  if (!pages.size) return;
  const part = world.run(() => board.look()), extra = world.run(() => board.lookExtra());
  const texts = (what: Parameters<typeof cut>[0]) => cut(what, PAGE).flatMap((one) => listMessages({ virtual: one }));
  let parts: string[] | undefined;
  let all: string[] | undefined;
  for (const page of pages) {
    if (page.socket.readyState !== page.socket.OPEN) continue;
    if (page.socket.bufferedAmount > FULL) { page.at = -1; continue; }
    if (page.at !== board.at) {
      const delta = part && page.at === board.at - 1 ? part : null;
      const messages = delta ? parts ??= texts(delta) : all ??= texts(board.everything());
      for (const text of messages) page.socket.send(text);
      page.at = board.at;
    }
    if (extra || page === fresh) for (const text of listMessages({ extra: extra ?? board.lastExtra })) page.socket.send(text);
    const cards = page.holds.length ? world.run(() => lookCards(page.holds, page.told)) : undefined;
    if (cards) for (const text of listMessages({ held: cards })) page.socket.send(text);
  }
  owner.next = Date.now() + Math.min(LATEST, (Date.now() - began) * SHARE);
}

// A page that is open. who: the administrator who is signed in there, looked at when it opens; it closes when that changes.
export function attend(socket: WebSocket, who: { id: string; name: string }, language: string) {
  const owner = ownerOf(who), page: Page = { socket, at: -1, holds: [], told: new Map() };
  owner.pages.add(page);
  void speaker(language).then((tr) => { owner.world.tr.now = tr; });
  tell(owner, page);
  socket.on("message", (data: Buffer) => {
    if (data.length > LONG) return;
    const text = String(data);
    if (text === "{\"virtual\":true}") page.at = -1; // it missed something
    else {
      if (!text.startsWith("{\"holds\":")) return;
      try { page.holds = (JSON.parse(text) as { holds: unknown[] }).holds.filter((id): id is string => typeof id === "string" && id.startsWith(OURS)).slice(0, HOLDS); } catch { return; }
      for (const id of page.told.keys()) if (!page.holds.includes(id)) page.told.delete(id);
    }
    owner.world.told?.();
  });
  socket.on("close", () => owner.pages.delete(page));
}

// One timeout for the next administrator whose virtual data expires, even with no pages open.
let expiry: NodeJS.Timeout | undefined;
function scheduleExpiry() {
  clearTimeout(expiry);
  let first: Owner | undefined;
  for (const owner of owners.values()) {
    if (owner.expires !== undefined && owner.expires < (first?.expires ?? Infinity)) first = owner;
  }
  const next = first;
  expiry = next?.expires === undefined ? undefined : setTimeout(() => emptyWorld(next), next.expires - Date.now()).unref();
}

function created(owner: Owner, at: number) {
  owner.expires = at + FIXED.virtual;
  scheduleExpiry();
}

// What there is virtually for somebody who looks at the files of all PCs together, see files.controller.ts. Undefined: nothing.
export async function virtualOf(req: Request) {
  const who = member(req), owner = who?.level === "admin" && who.id ? owners.get(who.id) : undefined;
  return owner && (await mayOwn(who!.id)) ? owner : undefined;
}

// Everything virtual goes, of all administrators: developer mode was switched off.
export function endVirtual() { for (const owner of owners.values()) emptyWorld(owner); }
export function emptyWorld(owner: Owner) {
  if (owner.expires !== undefined) {
    owner.expires = undefined;
    scheduleExpiry();
  }
  owner.turn++;
  owner.world.run(() => clear(owner.name, real));
  if (!owner.pages.size) {
    owner.world.stirred.clear();
    owner.board = new Board(() => version);
  }
}

export async function virtualAnswer(req: Request, res: Response, next: NextFunction) {
  const url = req.originalUrl, asked = { url, method: req.method, body: (req.body ?? {}) as Record<string, unknown> };
  if (!url.startsWith("/api/") || url.startsWith("/api/mcp") || !isVirtual(asked)) return next();
  try {
    const who = member(req);
    // Who has no developer mode has nothing virtual either.
    if (who?.level !== "admin" || !(await mayOwn(who.id))) return void res.status(404).json({ error: "가상 자료 없음" });
    if (isAll(req.body) && !mayDeleteAll(req) && /\/retention\/apply\/*$/i.test(new URL(url, "http://x").pathname)) throw new Error(WRONG.none);
    const { world } = ownerOf(who);
    res.json(await world.run(() => answer(asked, (query) => sayer(query.get("lang") ?? undefined, query.get("zone") ?? undefined))));
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
}

// ---- What is pressed in the small window of developer mode, and what a program asks over MCP

const ENDS: Ends[] = ["mixed", "ok", "failed"];
const whole = (value: unknown) => { if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) throw new Error("1 이상의 정수 입력 필요"); return value; };
export const endsOf = (value: unknown) => { if (!ENDS.includes(value as Ends)) throw new Error("지원하지 않는 값"); return value as Ends; };

// Only the numbers there are to choose from.
function listsOf(value: unknown): Lists {
  const all = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return Object.fromEntries(LISTS.flatMap(([, its]) => its).flatMap(([id]) => {
    const many = all[id] ?? 0;
    if (!MANY.includes(many as number)) throw new Error("지원하지 않는 값");
    return many ? [[id, many]] : [];
  }));
}

export async function makeScene(owner: Owner, scene: Scene) {
  const no = tooBig(scene);
  if (no) throw new Error(no);
  const at = Date.now();
  emptyWorld(owner);
  make(owner.world, scene);
  created(owner, at);
}
export const worldFor = async (id: string, name = "") => { if (!(await mayOwn(id))) throw new Error("개발 모드가 꺼져 있음. 켜는 곳은 대시보드 설정"); return ownerOf({ id, name }); };

@Controller("api/settings/virtual")
export class VirtualController {
  async onModuleInit() { off = new Set((await read()).devPhoneOff); }
  private async mine(req: Request) {
    const who = member(req);
    if (who?.level !== "admin") throw new Error("권한 없음");
    return worldFor(who.id, who.name);
  }
  @Get()
  async look(@Req() req: Request) {
    const { world } = await this.mine(req);
    return { ends: world.ends, pcs: world.pcs.length, cards: world.jobs.size };
  }
  @Post("make") @HttpCode(200)
  async make(@Req() req: Request, @Body() body: Record<string, unknown> = {}) {
    const owner = await this.mine(req), troubles = Array.isArray(body.troubles) ? body.troubles : [];
    await makeScene(owner, { lists: listsOf(body.lists), pcs: whole(body.pcs), cards: whole(body.cards), runs: whole(body.runs), files: whole(body.files), drills: body.drills === true, troubles: TROUBLES.map(([id]) => id).filter((id) => troubles.includes(id)) });
    return { ok: true };
  }
  @Post("do") @HttpCode(200)
  async do(@Req() req: Request, @Body() { what, ...body }: Record<string, unknown> = {}) {
    const owner = await this.mine(req);
    if (what === "phone") {
      const on = body.on === true;
      try {
        off = await update(d => {
          const phone = d.notify?.phone;
          if (!phone?.show) throw new Error("폰에서 상태 보기 꺼짐");
          if (!phone.list.some(p => p.relay)) throw new Error(NO_PHONE);
          if (on && taken(owner)) throw new Error("다른 관리자가 폰 앱에 전송 중");
          if (on) enabling = owner;
          const next = new Set(d.devPhoneOff);
          if (on) next.delete(owner.id); else next.add(owner.id);
          d.devPhoneOff = [...next];
          return next;
        });
        owner.world.phone = on;
      } finally {
        if (enabling === owner) enabling = undefined;
      }
      owner.world.run(() => stir());
      return { ok: true };
    }
    const all: Record<string, () => void> = {
      pcs: () => addPcs(Math.min(100, whole(body.n))), cards: addCards, ends: () => setEnds(endsOf(body.ends)), run: runAll, clear: () => emptyWorld(owner),
      connect: () => connect(body.online === true, typeof body.pc === "string" ? body.pc : undefined),
    };
    if (typeof what !== "string" || !Object.hasOwn(all, what)) throw new Error("지원하지 않는 값");
    const at = Date.now();
    owner.world.run(all[what]);
    if (what === "pcs" || what === "cards") created(owner, at);
    return { ok: true };
  }
}
