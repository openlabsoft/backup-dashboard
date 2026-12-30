// What goes when old backups are deleted on the page for the disks: exactly what was chosen there, without exceptions. The page counts with it and the server deletes by it.
export type Where = "main" | "copies" | "spot";
export function whereOf(value: unknown): Where {
  if (value !== "main" && value !== "copies" && value !== "spot") throw new Error("저장소 선택 필요");
  return value;
}
// Older PCs issue plain tickets, even when they silently default to the backup stores.
export const scoped = (token: unknown, where: Where) => typeof token === "string" && token.startsWith(where + ":");
export const tooOld = "이 PC의 대시보드 버전이 낮아 정리할 수 없음";

export type Rule = { n: number } | { before: string }; // n: the newest ones that stay; before: older ones go
export const goes = (at: string, nth: number, rule: Rule) => ("n" in rule ? nth >= rule.n : Date.parse(at) < Date.parse(rule.before)); // nth: from the newest, which is 0
export const yearsAgo = (years: number) => { const day = new Date(); day.setFullYear(day.getFullYear() - years); return day.toISOString(); };
