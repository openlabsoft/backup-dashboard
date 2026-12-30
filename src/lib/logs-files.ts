// The log files by their names: one for each day, and more when a day has very much to say. For the page too, so nothing here may need Node.
export type LogFile = { name: string; size: number };
export const LOG_NAME = /^(\d{4}-\d\d-\d\d)(?:\.(\d+))?\.log$/;
export const YEARS = 100; // the most that can be entered

export const dayOf = (name: string) => LOG_NAME.exec(name)?.[1] ?? "";
const partOf = (name: string) => Number(LOG_NAME.exec(name)?.[2] ?? 1);
export const inOrder = (a: string, b: string) => (dayOf(a) < dayOf(b) ? -1 : dayOf(a) > dayOf(b) ? 1 : partOf(a) - partOf(b));

// What is older than so many years. Never anything of today. Without years nothing is.
export function older(files: LogFile[], years: number, today: string) {
  const from = `${String(Number(today.slice(0, 4)) - years).padStart(4, "0")}${today.slice(4)}`;
  return years > 0 ? files.filter((f) => dayOf(f.name) < from && dayOf(f.name) < today) : [];
}

// The oldest files that together come closest to a share of all of them. Whole files only, at least one, and never one of today.
export function oldest(files: LogFile[], percent: number, today: string) {
  const goal = (files.reduce((sum, f) => sum + f.size, 0) * percent) / 100;
  const can = files.filter((f) => dayOf(f.name) < today).sort((a, b) => inOrder(a.name, b.name));
  let sum = 0, count = 0, best = Infinity;
  can.forEach((f, i) => { sum += f.size; if (Math.abs(sum - goal) < best) { best = Math.abs(sum - goal); count = i + 1; } });
  return can.slice(0, count);
}
