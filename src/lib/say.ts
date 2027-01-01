import { LANGUAGES } from "./languages";
import { remembered } from "./lines";
import { speaker } from "./notify-words";
import type { Say } from "./record-text";

// Texts, sizes and times as the page writes them for whoever looks at it: see src/i18n and src/components/format.ts.
const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
const no2 = (n: number) => String(n).padStart(2, "0");
const DAY = 24 * 60 * 60 * 1000;

export function sayer(lang = "ko", zone = here): Promise<Say> {
  const language = LANGUAGES.some(([id]) => id === lang) ? lang : "ko";
  let timeZone = zone;
  try { new Intl.DateTimeFormat("en", { timeZone }); } catch { timeZone = here; }
  const today = new Date().toDateString();
  return remembered(`say ${language} ${timeZone}`, today, async () => {
    const tr = await speaker(language);
    const numbers = [0, 1].map((digits) => new Intl.NumberFormat(language, { maximumFractionDigits: digits }));
    const months = /M\d/.test(new Date(2026, 11, 1).toLocaleDateString(language, { month: "short", day: "numeric" })) ? "en" : language;
    const dates = [undefined, "numeric" as const].map((year) => new Intl.DateTimeFormat(months, { year, month: "short", day: "numeric", timeZone }));
    // To ask for the hour of every record takes far too long. How far it is from Greenwich only changes on some days, and never within a quarter of an hour.
    const parts = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" });
    const offs = new Map<number, number>(), QUARTER = 15 * 60 * 1000, whole = new Map<number, number | null>(); // whole: of a day on which it does not change
    const local = (at: number): Date => {
      const day = Math.floor(at / DAY);
      let same = whole.get(day);
      if (same === undefined) { same = null; whole.set(day, null); const [a, b] = [day * DAY, (day + 1) * DAY - QUARTER].map((one) => local(one).getTime() - one); if (a === b) same = a; if (whole.size > 200_000) whole.clear(); whole.set(day, same); }
      if (same !== null) return new Date(at + same);
      const quarter = Math.floor(at / QUARTER) * QUARTER;
      let off = offs.get(quarter);
      if (off === undefined) {
        const p = Object.fromEntries(parts.formatToParts(quarter).map(({ type, value }) => [type, Number(value)]));
        if (offs.size > 50000) offs.clear();
        offs.set(quarter, off = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - quarter);
      }
      return new Date(at + off);
    };
    const thisYear = local(Date.now()).getUTCFullYear(), told = new Map<number, string>();
    const once = (at: Date) => {
      const day = Math.floor(at.getTime() / DAY);
      let text = told.get(day);
      if (text === undefined) told.set(day, text = dates[Number(at.getUTCFullYear() !== thisYear)].format(at.getTime() - (local(at.getTime()).getTime() - at.getTime())).replace(/ del? /g, " "));
      return text;
    };
    return {
      tr,
      bytes(n) {
        const units = ["B", "KB", "MB", "GB", "TB"];
        let i = 0;
        while (n >= 1023.5 && i < units.length - 1) { n /= 1024; i++; }
        return `${numbers[n < 10 && i > 0 ? 1 : 0].format(n)}${units[i]}`;
      },
      day(at) { const d = local(at); return `${d.getUTCFullYear()}-${no2(d.getUTCMonth() + 1)}-${no2(d.getUTCDate())}`; },
      date: (at) => once(local(at)),
      hour(at) { const d = local(at); return `${no2(d.getUTCHours())}:${no2(d.getUTCMinutes())}`; },
    };
  });
}
