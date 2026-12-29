import { Body, Controller, Get, Put } from "@nestjs/common";
import { autostart, setAutostart } from "../lib/autostart";

// Settings of the dashboard itself.
@Controller("api/settings")
export class SettingsController {
  @Get("autostart")
  async look() {
    return { on: await autostart() };
  }

  @Put("autostart")
  async change(@Body() body: { on?: unknown } = {}) {
    if (typeof body.on !== "boolean") throw new Error("켤지 끌지 고르세요.");
    const message = await setAutostart(body.on);
    return { on: await autostart(), message };
  }
}
