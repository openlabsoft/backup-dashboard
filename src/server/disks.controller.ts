import { Body, Controller, Get, HttpCode, type OnApplicationBootstrap, type OnModuleDestroy, Param, Post, Query } from "@nestjs/common";
import { check, clean, drop, retention, taskView, view } from "../lib/disks";
import { read } from "../lib/store";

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

  // Looks whether these can be deleted, and what that gives. Nothing is changed.
  @Post("check")
  @HttpCode(200)
  check(@Body() body: Record<string, unknown> = {}) {
    const files = Array.isArray(body.files) ? body.files as Record<string, unknown>[] : [];
    return check(files.flatMap((f) => (typeof f?.job === "string" && typeof f.name === "string" ? [{ job: f.job, name: f.name }] : [])));
  }

  // Deletes what a check found to be all right.
  @Post("clean")
  @HttpCode(200)
  clean(@Body() body: Record<string, unknown> = {}) {
    return clean(String(body.id ?? ""));
  }

  // Deletes one backup file, at one place or at all.
  @Post("drop")
  @HttpCode(200)
  drop(@Body() body: Record<string, unknown> = {}) {
    return drop(String(body.id ?? ""), String(body.place ?? ""), String(body.name ?? ""), body.every === true);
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
