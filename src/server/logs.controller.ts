import { Body, Controller, Get, HttpCode, type OnApplicationBootstrap, Post, Put, Query } from "@nestjs/common";
import { keepYears, keptYears, onTidied, today } from "../lib/log";
import { above, below, clear, files } from "../lib/logs";
import { dayOf, LOG_NAME, type LogFile, YEARS } from "../lib/logs-files";
import { addAct, update } from "../lib/store";

const size = (n: number) => (n < 1024 ** 2 ? `${Math.ceil(n / 1024)}KB` : `${(n / 1024 ** 2).toFixed(1)}MB`);
const tell = (gone: LogFile[], alone: boolean) => {
  const from = dayOf(gone[0].name), to = dayOf(gone.at(-1)!.name), all = size(gone.reduce((sum, f) => sum + f.size, 0));
  return update((d) => addAct(d, null, alone ? `지난 로그 자동 삭제 · ${from} ~ ${to} · ${all}` : `오래된 로그 삭제 · ${from} ~ ${to} · ${all}`, "did", ...(alone ? [""] : [])));
};

// The log files in data/logs. Only for who may do everything, see needs() in login.ts.
@Controller("api/logs")
export class LogsController implements OnApplicationBootstrap {
  onApplicationBootstrap() {
    onTidied((gone) => void tell(gone, true).catch((e) => console.error("not told of the deleted log", e)));
  }

  @Get()
  async look() {
    return { files: await files(), years: keptYears(), today: today() };
  }

  // Without a place the last ones. With a day the ones from then on.
  @Get("lines")
  lines(@Query("way") way?: string, @Query("file") file?: string, @Query("at") at?: string, @Query("errors") errors?: string, @Query("find") find?: string) {
    const wanted = { errors: errors === "yes", find: String(find ?? "").slice(0, 200) };
    if (file === undefined) return above(null, wanted);
    const place = { file: String(file), at: Number(at) };
    if (!LOG_NAME.test(place.file) || !Number.isSafeInteger(place.at) || place.at < 0) throw new Error("로그 위치가 올바르지 않음");
    return way === "down" ? below(place, wanted) : above(place, wanted);
  }

  @Put("keep")
  async keep(@Body() body: { years?: unknown } = {}) {
    const { years } = body;
    if (typeof years !== "number" || !Number.isInteger(years) || years < 0 || years > YEARS) throw new Error(`햇수는 1에서 ${YEARS} 사이`);
    if (years !== keptYears()) await update((d) => addAct(d, null, years ? `로그 보관 변경 · 최근 ${years}년치만 남김` : "로그 보관 변경 · 지우지 않음"));
    keepYears(years);
    return this.look();
  }

  // The oldest ones, up to the file that the person was shown.
  @Post("clear")
  @HttpCode(200)
  async clear(@Body() body: { upTo?: unknown } = {}) {
    const { gone, left } = await clear(String(body.upTo ?? ""));
    if (gone.length) await tell(gone, false);
    if (left) throw new Error(`로그 파일 ${left}개를 지우지 못함. 다른 프로그램이 사용 중일 수 있음`);
    return this.look();
  }
}
