// What goes when old backups are deleted on the page for the disks: exactly what was chosen there. Only by the age the newest one at each place always stays, see marked in retention.ts. The page counts with it and the server deletes by it.
export type Where = "main" | "copies" | "spot";
export function whereOf(value: unknown): Where {
  if (value !== "main" && value !== "copies" && value !== "spot") throw new Error("저장소 선택 필요");
  return value;
}
// Older PCs issue plain tickets, even when they silently default to the backup stores.
export const scoped = (token: unknown, where: Where) => typeof token === "string" && token.startsWith(where + ":");
export const tooOld = "이 PC의 대시보드 버전이 낮아 정리할 수 없음";

export const MAX_DAYS = 36500;
export const dayError = "1~36500 사이의 정수 필요";
export const upgrade = "이 PC의 프로그램 버전업 필요";
export const validDays = (days: unknown): days is number => typeof days === "number" && Number.isInteger(days) && days >= 1 && days <= MAX_DAYS;
export type Cleanup = { n: number } | { days: number } | { all: true };

export function allOf(body: Record<string, unknown>) {
  if (!("all" in body)) return false;
  const spot = body.where === "spot"; // on one disk only what the page listed there goes
  if (body.all !== true || body.free !== true || (body.where !== "main" && body.where !== "copies" && !spot) ||
      "n" in body || "days" in body || (spot ? !body.spot : "spot" in body) || ((spot || body.listed !== undefined) && (!Array.isArray(body.listed) || !body.listed.length))) throw new Error("저장소 선택 필요");
  return true;
}
// What the server says when the administrator was not the right one: nothing was deleted then, and it can be tried again.
export const WRONG = { none: "관리자 아이디와 비밀번호 필요", not: "관리자 아이디나 비밀번호가 맞지 않음", nobody: "관리자 계정 없음", often: "시도 횟수 초과" };
export const isWrong = (message: string) => Object.values(WRONG).some((one) => message.startsWith(one));
export const allPrefix = (where: Where) => where + ":all:";

// Only the PC holding the files decides the cutoff. Never accept a date or an old unit from a client.
export function daysOf(body: Record<string, unknown>) {
  if ("years" in body || "before" in body) throw new Error(upgrade);
  if (!("days" in body)) return;
  if (!validDays(body.days) || "n" in body || body.free !== true) throw new Error(dayError);
  return body.days;
}
export const dayPrefix = (where: Where, days: number) => `${where}:days:${days}:`;
export const dayTicket = (token: unknown, where: Where, days: number) => typeof token === "string" && token.startsWith(dayPrefix(where, days));
export const byDays = (days: number) => ({ days, before: new Date(Date.now() - days * 86400000).toISOString() });

export type Rule = { all: true } | { n: number } | { days: number; before: string }; // n: the newest ones that stay; before: older ones go
export const goes = (at: string, nth: number, rule: Rule) => "all" in rule || ("n" in rule ? nth >= rule.n : Date.parse(at) < Date.parse(rule.before)); // nth: from the newest, which is 0
