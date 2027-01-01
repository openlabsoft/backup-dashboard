import look from "./Part.module.css";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

// How often a backup runs, as short as it goes: the days of the week, or every how many days. Nothing when neither is set.
export function every(weekdays: number[] | undefined, days: number | string | undefined) {
  if (weekdays) return weekdays.length === 7 ? "매일" : <span key="week" className={look.week}>{[1, 2, 3, 4, 5, 6, 0].filter((d) => weekdays.includes(d)).map((d) => <i key={d}>{WEEKDAYS[d]}</i>)}</span>;
  return String(days) === "1" ? "매일" : days && `${days}일마다`;
}
