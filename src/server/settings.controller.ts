import { Body, Controller, Get, HttpCode, Post, Put } from "@nestjs/common";
import { autostart, setAutostart } from "../lib/autostart";
import { limitsNow } from "../lib/limits";
import { machine } from "../lib/machine";
import type { Diff } from "../lib/records";
import { addAct, read, update } from "../lib/store";
import { stop } from "../lib/stop";
import { parseSpeed, type Speed } from "../lib/speed";
import { speedNow } from "../lib/upload-speed";
import { parseLimits } from "../lib/validate";
import { endVirtual } from "./virtual";

// Settings of the dashboard itself.
@Controller("api/settings")
export class SettingsController {
  @Get("pc")
  pc() {
    return machine();
  }

  @Get("autostart")
  async look() {
    return { on: await autostart() };
  }

  @Put("autostart")
  async change(@Body() body: { on?: unknown } = {}) {
    if (typeof body.on !== "boolean") throw new Error("켜기 또는 끄기 값 필요");
    const message = await setAutostart(body.on);
    return { on: await autostart(), message };
  }

  // Developer mode: a new version is looked for all the time.
  @Get("dev")
  async dev() {
    return { on: !!(await read()).dev };
  }

  @Put("dev")
  async setDev(@Body() body: { on?: unknown } = {}) {
    if (typeof body.on !== "boolean") throw new Error("켜기 또는 끄기 값 필요");
    const on = body.on;
    await update((d) => { d.dev = on; addAct(d, null, `개발 모드 ${on ? "켜짐" : "꺼짐"}`); });
    if (!on) endVirtual();
    return { on };
  }

  @Post("stop")
  @HttpCode(200)
  async stop() {
    await stop();
    return { ok: true };
  }

  // How much can be entered in the settings of a backup.
  @Get("limits")
  async limits() {
    await read();
    return limitsNow();
  }

  @Put("limits")
  async limit(@Body() body: Record<string, unknown> = {}) {
    const limits = parseLimits(body), what = body.hours !== undefined ? "백업 최대 시간 변경" : body.again !== undefined ? "새 버전 확인 재시도 횟수 변경" : "개수 제한 변경";
    await update((d) => { d.limits = limits; addAct(d, null, what); });
    return this.limits();
  }

  // How fast anything goes from this PC to a cloud.
  @Get("speed")
  async speed() {
    await read();
    return speedNow();
  }

  @Put("speed")
  async setSpeed(@Body() body: Record<string, unknown> = {}) {
    const next = parseSpeed(body);
    const word = ({ on }: Speed) => (on ? "켜짐" : "꺼짐"), times = ({ slots, rest }: Speed) => [...slots.map((s) => `${s.from}~${s.to} ${s.mb}MB/s`), rest === null ? "제한 없음" : `그 밖의 시간 ${rest}MB/s`].join(", ");
    await read();
    const before = speedNow();
    const diff = ([["클라우드 업로드 속도 제한", word(before), word(next)], ["시간대마다 업로드 속도", times(before), times(next)]] satisfies Diff[]).filter(([, was, is]) => was !== is);
    await update((d) => { d.speed = next; if (diff.length) addAct(d, null, "업로드 속도 제한 변경", "did", undefined, { kind: "settings", diff }); });
    return this.speed();
  }
}
