import { Body, Controller, Get, HttpCode, type OnApplicationBootstrap, type OnModuleDestroy, Param, Post, Query } from "@nestjs/common";
import { carry, drop, moveFiles, retention, taskView, view } from "../lib/disks";
import { storedCopies } from "../lib/copies";
import { guestsNow } from "../lib/guests";
import { read } from "../lib/store";
import { wordsOf } from "./words-of";

const HOUR = 60 * 60 * 1000;

// How much room the backups take, and the deleting of old ones. Reading needs the level "view", everything else "delete", see needs() in login.ts.
@Controller("api/disks")
export class DisksController implements OnApplicationBootstrap, OnModuleDestroy {
  private timer?: NodeJS.Timeout;

  // The free room is written down once a day, also when nobody looks.
  onApplicationBootstrap() {
    this.timer = setInterval(() => void read().then(({ jobs }) => (jobs.some((j) => !j.draft) ? view() : undefined)).catch((e) => console.error("disks not looked at", e)), HOUR);
    this.timer.unref();
  }
  onModuleDestroy() { clearInterval(this.timer); }

  // `open`: somebody has the files of a disk open, so each is looked at whether it is as the backup left it.
  @Get()
  async look(@Query("open") open?: string) {
    return view(open === "yes");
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

  // Deletes one backup file, at one place or at all.
  @Post("drop")
  @HttpCode(200)
  drop(@Body() body: Record<string, unknown> = {}) {
    return drop(String(body.id ?? ""), String(body.place ?? ""), String(body.name ?? ""), body.every === true, body.single === true);
  }

  // Copies one backup file to a copy store and then deletes the original. Copying alone takes less, see jobs.controller.ts.
  @Post("move")
  @HttpCode(200)
  async move(@Body() body: Record<string, unknown> = {}) {
    await carry(String(body.id ?? ""), wordsOf(body), true);
    return { ok: true };
  }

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
  apply(@Body() body: Record<string, unknown> = {}) { return retention(body, true); }

  @Get("task/:id")
  task(@Param("id") id: string) {
    return taskView(id);
  }
}
