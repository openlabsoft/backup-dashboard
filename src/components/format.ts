import { language } from "@/i18n";
import { type Age, ageOf } from "@/lib/age";

// In Korean by hand, in other languages by the browser.
const unit = (n: number, of: string) => new Intl.NumberFormat(language, { style: "unit", unit: of, unitDisplay: "short" }).format(n);
const before = (n: number, of: Intl.RelativeTimeFormatUnit) => new Intl.RelativeTimeFormat(language, { numeric: "auto", style: "short" }).format(-n, of);

// A day with the name of its month, so that it reads as a date: 12월 28일, Dec 28. A language that the browser has no names of months for gets the English ones. Without the "de" between them, as Spanish has it.
const months = /M\d/.test(new Date(2026, 11, 1).toLocaleDateString(language, { month: "short", day: "numeric" })) ? "en" : language;
export const date = (at: number | Date, year = false) => new Date(at).toLocaleDateString(months, { year: year ? "numeric" : undefined, month: "short", day: "numeric" }).replace(/ del? /g, " ");
// Made once: a card has many of them.
const times = new Intl.DateTimeFormat(language, { month: language === "ko" ? "long" : "short", day: "numeric", hour: "numeric", minute: "2-digit" });
export const time = (iso: string) => { const at = new Date(iso); return isNaN(at.getTime()) ? String(at) : times.format(at); };
const no2 = (n: number) => String(n).padStart(2, "0");
export const dayKey = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${no2(d.getMonth() + 1)}-${no2(d.getDate())}`; };
export const hour = (iso: string) => { const d = new Date(iso); return `${no2(d.getHours())}:${no2(d.getMinutes())}`; };
const rowDate = new Intl.DateTimeFormat(language, { year: "numeric", month: "2-digit", day: "2-digit" });
export const timestamp = (iso: string) => {
  const date = language === "ko" ? dayKey(iso).replaceAll("-", ".") : rowDate.format(Date.parse(iso));
  return `${date} ${hour(iso)}`;
};
// The same in words, for choosing a backup file. Other languages keep their own form.
export const madeAt = (iso: string) => {
  const d = new Date(iso);
  return language === "ko" ? `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 ${d.getHours()}시 ${d.getMinutes()}분` : timestamp(iso);
};
// How many records at most: 100만, and in full where the word for it would be a long one.
const most = new Intl.NumberFormat(language, { notation: /^(ko|ja|zh)/.test(language) ? "compact" : "standard", useGrouping: "always" });
export const mostWord = (max: number, unit = "") => (max ? `${most.format(max)}${unit}` : "제한 없음");
const numbers = [0, 1].map((digits) => new Intl.NumberFormat(language, { maximumFractionDigits: digits }));

export function bytes(n: number) {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  // From where it would be rounded to 1,024: that is one of the next unit.
  while (n >= 1023.5 && i < units.length - 1) { n /= 1024; i++; }
  return `${numbers[n < 10 && i > 0 ? 1 : 0].format(n)}${units[i]}`;
}

// Three digits at most, "10G", "350M".
export function brief(n: number) {
  let i = 0;
  while (n >= 999.5 && i < 4) { n /= 1024; i++; }
  return `${numbers[n < 9.95 && i > 0 ? 1 : 0].format(n)}${"BKMGT"[i]}`;
}

export function took(ms: number) {
  const s = Math.max(1, Math.round(ms / 1000));
  const m = Math.floor(s / 60);
  if (language !== "ko") return s < 60 ? unit(s, "second") : m < 60 ? `${unit(m, "minute")} ${unit(s % 60, "second")}` : `${unit(Math.floor(m / 60), "hour")} ${unit(m % 60, "minute")}`;
  if (s < 60) return `${s}초`;
  return m < 60 ? `${m}분 ${s % 60}초` : `${Math.floor(m / 60)}시간 ${m % 60}분`;
}

// The same as on the eggs, in full words: from one minute on, in the largest unit alone.
export const OLD = { minute: "분", hour: "시간", day: "일", week: "주", month: "달", year: "년" };
const far = new Intl.RelativeTimeFormat(language, { numeric: "always", style: "short" });
export const old = ({ n, unit }: Age) => (language === "ko" ? `${n}${OLD[unit]} 전` : far.format(-n, unit));
export const since = (at: string | null | undefined, now: number) => { const age = ageOf(at, now); return age ? old(age) : ""; };

export function ago(at: number, now = Date.now()) {
  const m = Math.floor((now - at) / 60000);
  if (language !== "ko") return m < 1 ? before(0, "second") : m < 60 ? before(m, "minute") : m < 24 * 60 ? before(Math.floor(m / 60), "hour") : before(Math.floor(m / 60 / 24), "day");
  if (m < 1) return "방금";
  if (m < 60) return `${m}분 전`;
  return m < 24 * 60 ? `${Math.floor(m / 60)}시간 전` : `${Math.floor(m / 60 / 24)}일 전`;
}

// A time of day that is set, "21:30".
export function clock(t: string, numeric = false) {
  const [h, m] = t.split(":").map(Number);
  if (numeric || language !== "ko") return new Date(2026, 0, 1, h, m).toLocaleTimeString(language, { hour: "numeric", minute: "2-digit" });
  return `${h < 12 ? "오전" : "오후"} ${h % 12 || 12}시${m ? ` ${m}분` : ""}`;
}
export const about = (ms: number) => (ms < 60000 ? "1분 안에 끝남" : ms < 3600000 ? `약 ${Math.ceil(ms / 60000)}분 남음` : `약 ${Math.floor(ms / 3600000)}시간 ${Math.floor((ms % 3600000) / 600000) * 10}분 남음`);
