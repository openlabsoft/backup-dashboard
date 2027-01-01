import { Body, Controller, Get, HttpCode, Post, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import { backupsSeen, seeBackups } from "../lib/backups-seen";
import { everything } from "../lib/board";
import { issuePage } from "../lib/issues";
import { member } from "../lib/login";
import { noticeFailures } from "../lib/notify";
import { type Ask, filesEggs, filesFound, filesGroups, filesHead, filesList, filesNames, filesRows, filesTallest, Inventory, type Scope, type Viewer, type Virtual, type Wanted } from "../lib/file-pages";
import { stateOf, through } from "../lib/pcs";
import { madeBy, shelfPage } from "../lib/shelf-pages";
import { answer } from "../lib/virtual/answer";
import type { Files } from "../lib/file-eggs";
import { long, views } from "../lib/virtual/crowd";
import { shelves } from "../lib/virtual/disks";
import { Far, placesOfKept } from "../lib/virtual/files";
import { depotIds } from "../lib/virtual/stores";
import { pcOf, shown, shownOn, type World } from "../lib/virtual/world";
import type { JobView } from "../lib/types";
import { HERE, OURS } from "../lib/virtual-id";
import { sayer } from "../lib/say";
import { tabCounts, virtualCounts } from "../lib/tab-counts";
import { virtualOf } from "./virtual";

// This PC answers by itself, another one through its line.
const ofReal: Ask = async <T>(pc: string, url: string) => {
  const { pathname, searchParams: query } = new URL(url, "http://x");
  if (pc) {
    const { status, body } = await through(pc, "view", "GET", url, undefined);
    if (status >= 400) throw new Error((body as { error?: string } | null)?.error ?? "처리 실패");
    return body as T;
  }
  const named = /^\/api\/jobs\/([\w-]+)\/log\/named$/.exec(pathname)?.[1];
  return (named ? await madeBy(named, query.getAll("name")) : await shelfPage(query.get("rev") ?? undefined, query.get("next") ?? undefined)) as T;
};
const real = new Inventory(ofReal);
const worlds = new WeakMap<World, Inventory>();
function inventoryOf(world: World) {
  let its = worlds.get(world);
  if (!its) worlds.set(world, its = new Inventory(async <T>(pc: string, url: string) => await world.run(() => answer({ url: pc ? `/api/pc/${pc}${url}` : url, method: "GET", body: {} }, (query) => sayer(query.get("lang") ?? undefined, query.get("zone") ?? undefined))) as T));
  return its;
}

// The virtual cards that are kept: all others go by the rule, see lib/virtual/files.ts. They stay for as long as nothing is different.
const cards = new WeakMap<World, { rev: number; jobs: JobView[]; places: Map<string, number> }>();
function cardsOf(world: World) {
  let its = cards.get(world);
  if (its?.rev !== world.rev) cards.set(world, its = world.run(() => {
    const places = placesOfKept(), own = [...places.keys()].sort((a, b) => places.get(a)! - places.get(b)!);
    return { rev: world.rev, places, jobs: [...shownOn(""), ...own.map((id) => shown(id)!)] };
  }));
  return its;
}
// What they have on a PC.
const kept = new WeakMap<World, Map<string, Files & { ids: string }>>();
function keptOn(world: World, pc: string): Files {
  let mine = kept.get(world);
  if (!mine) kept.set(world, mine = new Map());
  const its = pcOf(pc)!, had = mine.get(pc), checked = () => depotIds(its);
  if (!world.jobs.owned(pc).size) {
    const ids = checked();
    if (had?.rev === "" && had.ids === ids.join()) return had;
    const none = { rev: "", ids: ids.join(), files: [], spots: new Map(), problems: [], ships: false, checked: ids, whole: true };
    mine.set(pc, none);
    return none;
  }
  const { files, mark, problems, view } = shelves(pc, true), rev = `own ${mark} ${view.checkedDepots}`;
  if (had?.rev === rev) return had;
  const now = { rev, ids: "", files, spots: new Map(view.spots.map((s) => [s.id, s])), problems, ships: false, checked: view.checkedDepots ?? [], whole: true };
  mine.set(pc, now);
  return now;
}
export const virtualFiles = (world: World): Virtual => ({
  far: (pcs) => new Far(world, pcs), kept: (pc) => keptOn(world, pc), places: () => cardsOf(world).places,
  now: (work) => world.run(work), run: (work) => long(world, work),
});

// The files of all PCs that are shown, a page at a time: see file-pages.ts. Only for looking, with the level "view", see needs() in login.ts.
@Controller("api/files")
export class FilesController {
  private async viewer(req: Request): Promise<Viewer> {
    const owner = await virtualOf(req), virtual = owner && inventoryOf(owner.world);
    return {
      key: owner?.world ?? real,
      virtual: owner && virtualFiles(owner.world),
      // In the order of the page: what is virtual comes after everything that is real.
      all: () => {
        const { pcs, jobs = [] } = everything(), more = owner?.board.everything(), list = pcs?.list ?? [];
        real.only(new Set(list.map(({ id }) => id)));
        virtual?.only(new Set([HERE, ...more!.pcs!.list.map(({ id }) => id)]));
        return more ? { list: [...list, ...more.pcs!.list.filter(({ id }) => id)], jobs: [...jobs, ...cardsOf(owner!.world).jobs] } : { list, jobs };
      },
      views: (ids) => (owner ? owner.world.run(() => views(ids)) : {}),
      inventory: (pc) => (virtual && pc.startsWith(OURS) ? virtual : real),
    };
  }

  // Nothing is changed by it. The ids of a thousand PCs are too much for an address.
  @Post("head")
  @HttpCode(200)
  async head(@Req() req: Request, @Body() { pcs, rev, look }: Record<string, unknown> = {}) {
    if (!Array.isArray(pcs) || !pcs.every((id) => typeof id === "string")) throw new Error("PC 선택 필요");
    return filesHead(await this.viewer(req), pcs, typeof rev === "string" ? rev : undefined, look !== "wait");
  }
  @Get("issues")
  async issues(@Req() req: Request, @Query("page") page?: string, @Query("kind") kind?: string, visit?: string) {
    const virtual = await virtualOf(req), { pcs, jobs, depots } = everything();
    return issuePage(pcs?.list ?? [], jobs ?? [], virtual?.world, Number(page), kind, (id) => id ? stateOf(id)?.noticeFailures ?? [] : noticeFailures(), member(req)?.id, visit, depots);
  }
  // The window with the faults is open: they are seen with that. visit: the same for as long as it stays open.
  @Post("issues")
  @HttpCode(200)
  openIssues(@Req() req: Request, @Body() { page, kind, visit }: Record<string, unknown> = {}) {
    if (typeof visit !== "string" || !/^[\w-]{8,64}$/.test(visit)) throw new Error("장애 창 확인 불가");
    return this.issues(req, String(page), String(kind ?? ""), visit);
  }
  // Up to which one this member has seen the recent backups: told when their window is closed.
  @Get("recent")
  async seenBackups(@Req() req: Request) { return backupsSeen(member(req)?.id, (await virtualOf(req))?.world); }
  @Post("recent")
  @HttpCode(200)
  async seeBackups(@Req() req: Request, @Body() told: Record<string, unknown> = {}) {
    await seeBackups(member(req)?.id, everything().pcs?.list.map(({ id }) => id), told, (await virtualOf(req))?.world);
    return { ok: true };
  }
  // How many files and disks each PC has, for the tabs.
  @Get("counts")
  async counts(@Req() req: Request) {
    const owner = await virtualOf(req);
    return { real: await tabCounts(), ...(owner && { virtual: await virtualCounts(owner.world) }) };
  }
  @Get("found")
  async found(@Req() req: Request, @Query() wanted: Wanted) { return filesFound(await this.viewer(req), wanted); }
  @Get("rows")
  async rows(@Req() req: Request, @Query() wanted: Wanted) { return filesRows(await this.viewer(req), wanted); }
  @Get("eggs")
  async eggs(@Req() req: Request, @Query() wanted: Wanted) { return filesEggs(await this.viewer(req), wanted); }
  @Get("list")
  async list(@Req() req: Request, @Query() wanted: Wanted) { return filesList(await this.viewer(req), wanted); }
  // These say which pages or shelves are open, of up to a thousand PCs. Nothing is changed by them either.
  @Post("groups")
  @HttpCode(200)
  async groups(@Req() req: Request, @Query() wanted: Wanted, @Body() scope: Scope = {}) { return filesGroups(await this.viewer(req), wanted, scope); }
  @Post("tallest")
  @HttpCode(200)
  async tallest(@Req() req: Request, @Query() wanted: Wanted, @Body() how: Record<string, unknown> = {}) { return filesTallest(await this.viewer(req), wanted, how); }
  @Post("names")
  @HttpCode(200)
  async names(@Req() req: Request, @Query() wanted: Wanted, @Body() scope: Scope = {}) { return filesNames(await this.viewer(req), wanted, scope); }
}
