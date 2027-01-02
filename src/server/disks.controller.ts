import { countsHere } from "../lib/tab-counts";
import { Body, Controller, Get, HttpCode, type OnApplicationBootstrap, type OnModuleDestroy, Param, Post, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import { WRONG } from "../lib/keep";
import { isAll, mayDeleteAll } from "./delete-all";
import { carry, moveFiles, putBack, standing } from "../lib/disk-moves";
import { settleSwaps } from "../lib/swap";
import { drop, dropMany, retention, stopTask, taskSums, taskView } from "../lib/disks";
import { disksPage, filesPage, usesPage, withAccounts } from "../lib/disk-pages";
import { accountAt, accountsHere, accountsOf, view } from "../lib/disk-view";
import { storedCopies } from "../lib/copies";
import { lodgersHere } from "../lib/lodgers";
import { lyingOf } from "../lib/lying";
import { markFile } from "../lib/mark-file";
import { cardEggs } from "../lib/recent-eggs";
import { numbersOf, pageById } from "../lib/pages";
import { shelfPage } from "../lib/shelf-pages";
import { guestsNow } from "../lib/guests";
import { type Data, read, readHistory, saved } from "../lib/store";
import { makers } from "../lib/shelves";
import { alarm } from "../lib/clock";
import { dayBegin } from "../lib/daily";
import { placesOf } from "../lib/places";
import { wordsOf } from "./words-of";

const HOUR = 60 * 60 * 1000;

// What is asked for at the same time, or one page after the other, is of the same look at the disks: it goes through all of them.
const KEEP = 10 * 1000; // ms after somebody asked for more of it
type Looked = { value: ReturnType<typeof view>; over: boolean; timer?: NodeJS.Timeout };
const looks = new Map<boolean, Looked>();
function sameLook(open: boolean, after?: string) {
  let known = looks.get(open);
  if (!known || (known.over && !after)) {
    const mine: Looked = known = { value: view(open), over: false };
    looks.set(open, mine);
    void mine.value.then(() => { mine.over = true; }, () => { if (looks.get(open) === mine) looks.delete(open); });
  }
  const mine = known;
  clearTimeout(mine.timer);
  mine.timer = setTimeout(() => { if (looks.get(open) === mine) looks.delete(open); }, KEEP).unref();
  return mine.value;
}

// How much room the backups take, and the deleting of old ones. Reading needs the level "view", everything else "delete", see needs() in login.ts.
@Controller("api/disks")
export class DisksController implements OnApplicationBootstrap, OnModuleDestroy {
  // The free room is written down once a day, also when nobody looks: soon after the day began, and an hour after the start or after there are other places.
  private readonly timer = alarm(() => void this.remember());
  private places = "";
  private next = Infinity;
  private tries = 0;
  private wake(at: number) { this.timer(this.next = at); }
  // What lies in the permanent stores is written down whenever the disks are looked at, and that is done soon after something was copied, moved or deleted too.
  private readonly lies = alarm(() => void view().catch((e) => console.error("disks not looked at", e)));
  private last = "";
  private readonly seen = ({ jobs, depots = [], acts, guests }: Data) => {
    const last = JSON.stringify([acts?.[0]?.id, guests?.length]);
    if (last !== this.last) { this.last = last; if (guests?.length || jobs.some((j) => j.stores?.length)) this.lies(Date.now() + 60_000); }
    const places = JSON.stringify([jobs.filter((j) => !j.draft).map((j) => [placesOf(j).map(({ dest, drive }) => drive?.folder ?? dest), j.stores?.map((s) => s.dest)]), depots.map((d) => d.drive?.folder ?? d.dest)]);
    if (places === this.places) return;
    this.places = places;
    this.tries = 0;
    this.wake(Math.min(this.next, Date.now() + HOUR));
  };
  private async remember() {
    this.next = Infinity;
    try {
      if (!(await read()).jobs.some((j) => !j.draft)) return;
      const { spots } = await view(), unknown = spots.filter((s) => s.free === null);
      // A disk that is away can come back. Some clouds never tell how much room there is.
      const again = unknown.some((s) => !s.cloud) || (unknown.length > 0 && ++this.tries < 3);
      if (!again) this.tries = 0;
      this.wake(again ? Date.now() + HOUR : dayBegin(Date.now(), 1) + 60_000);
    } catch (e) {
      console.error("disks not looked at", e);
      this.wake(Date.now() + HOUR);
    }
  }
  onApplicationBootstrap() {
    void settleSwaps();
    saved.add(this.seen);
    void read().then(this.seen, () => this.wake(Date.now() + HOUR));
  }
  onModuleDestroy() { saved.delete(this.seen); this.timer(); this.lies(); }

  // `open`: somebody has the files of a disk open, so each is looked at whether it is as the backup left it.
  @Get()
  async look(@Query("open") open?: string) {
    return view(open === "yes");
  }
  // All files with what the logs say of them, see shelf-pages.ts.
  @Get("shelves")
  shelves(@Query("rev") rev?: string, @Query("next") next?: string) {
    return shelfPage(rev, next);
  }
  // Only how many there are, for the tabs.
  @Get("counts")
  counts() {
    return countsHere();
  }
  // The same in pages: the disks, what is on one of them, and the files of one card there.
  @Get("page")
  async page(@Query("after") after?: string) {
    const page = disksPage(await sameLook(false, after), after);
    return withAccounts(page, await accountsOf(page.items));
  }
  // Whose account the cloud is that a backup file is in, for the details of that file.
  @Get("account")
  async account(@Query("job") job = "", @Query("place") place = "") {
    return { account: await accountAt(job, place) };
  }
  // The same for all cloud stores of this PC, for wherever one of them is named.
  @Get("accounts")
  async accounts() {
    return { accounts: await accountsHere() };
  }
  // The files of one card at each of its places and permanent stores, for the eggs in their lines.
  @Get("lying")
  async lying(@Query("card") card = "", @Query("at") at?: string, @Query("start") start?: string, @Query("count") count?: string) {
    const its = (await cardEggs(new Set([card]), true)).get(card);
    return its ? lyingOf(its.job, its.eggs, { at, start: numbersOf(start, 1)[0], count: numbersOf(count, 1)[0] }) : [];
  }
  // The newest files here of cards on other PCs.
  @Get("lodgers")
  lodgers() {
    return lodgersHere();
  }
  @Get("uses")
  async uses(@Query("spot") spot = "", @Query("after") after?: string) {
    return usesPage(await sameLook(false, after), spot, after);
  }
  @Get("files")
  async files(@Query() { after, open, ...of }: Record<string, string | undefined> = {}) {
    const page = filesPage(await sameLook(open === "yes", after), of, after);
    if (!page.months || !of.card) return page;
    // With what the log says of each, for the eggs in the lines.
    const job = (await read()).jobs.find(({ id }) => id === of.card), make = job && makers({ places: placesOf(job).map(({ id }) => id), sync: job.method === "sync", log: await readHistory(job.id) });
    return make ? { ...page, items: page.items.map((file) => ({ ...file, ...make(file) })) } : page;
  }

  @Get("copies/:id")
  async copies(@Param("id") id: string) {
    const [local, guests] = await Promise.all([storedCopies(id), guestsNow(id)]);
    const received = await Promise.all(guests.map(async ({ one, title, look }) => {
      if (look) try { await look(); } catch { return []; }
      return [{ title, name: one.name, bytes: one.bytes, made: one.made }];
    }));
    return { copies: [...local, ...received.flat()] };
  }
  @Get("copies/:id/page")
  async copiesPage(@Param("id") id: string, @Query("after") after?: string) {
    const { copies } = await this.copies(id);
    return pageById(copies, (one) => JSON.stringify([one.name, one.title, one.made, one.bytes]), after);
  }

  // Deletes one backup file, at one place or at all, or several, each only where it is.
  @Post("drop")
  @HttpCode(200)
  drop(@Body() body: Record<string, unknown> = {}) {
    if (body.files !== undefined) return dropMany(body.files);
    return drop(String(body.id ?? ""), String(body.place ?? ""), String(body.name ?? ""), body.every === true, body.single === true);
  }

  // A note or a lock on one backup file where it lies, see file-marks.ts.
  @Post("mark")
  @HttpCode(200)
  mark(@Body() body: Record<string, unknown> = {}) { return markFile(body); }

  // Copies one backup file to a copy store and then deletes the original. Copying alone takes less, see jobs.controller.ts.
  @Post("move")
  @HttpCode(200)
  async move(@Body() body: Record<string, unknown> = {}) {
    const wish = wordsOf(body);
    await (wish.back ? putBack(String(body.id ?? ""), wish) : carry(String(body.id ?? ""), wish, true));
    return { ok: true };
  }

  // What is there already, before it is asked whether it is overwritten.
  @Post("there")
  @HttpCode(200)
  there(@Body() body: Record<string, unknown> = {}) { return standing(String(body.id ?? ""), wordsOf(body)); }

  @Post("move-many")
  @HttpCode(200)
  async moveMany(@Body() body: Record<string, unknown> = {}) {
    if (!Array.isArray(body.names) || !body.names.every((name) => typeof name === "string" && name)) throw new Error("없는 백업 파일");
    await moveFiles(String(body.id ?? ""), body.names, String(body.store ?? ""), body.overwrite === true);
    return { ok: true };
  }

  @Post("retention/preview")
  @HttpCode(200)
  preview(@Body() body: Record<string, unknown> = {}) { return retention(body, false); }

  @Post("retention/apply")
  @HttpCode(200)
  async apply(@Req() req: Request, @Body() body: Record<string, unknown> = {}) {
    if (isAll(body) && !mayDeleteAll(req)) throw new Error(WRONG.none);
    const task = await retention(body, true);
    return body.sums === true && "id" in task ? taskSums(task.id) : task;
  }

  @Get("task/:id")
  task(@Param("id") id: string) {
    return taskView(id);
  }
  @Get("task/:id/sums")
  sums(@Param("id") id: string) {
    return taskSums(id);
  }

  @Post("task/:id/stop")
  @HttpCode(200)
  stop(@Param("id") id: string) {
    stopTask(id);
    return { ok: true };
  }
}
