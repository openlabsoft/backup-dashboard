import type { CheckUse } from "@/lib/types";
import { learn } from "./folder-names";
import { to } from "./me";
import { answer as drawn } from "./pretend";

type Question = { value: string; use: CheckUse; open?: boolean; again?: boolean; job?: string; place?: string; clientId?: unknown; clientSecret?: unknown; form?: Record<string, unknown> };

// Asks the program to test one setting. Nothing is saved.
export async function check(question: Question): Promise<{ good: boolean; text: string }> {
  if (drawn("/api/check", "POST", question)) return { good: true, text: "정상" };
  try {
    const r = await fetch(to("/api/check", question), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(question) });
    const answer = await r.json();
    if (question.use === "drive" && r.ok && answer.way) learn(question.job ?? "", question.value, answer.way);
    return { good: r.ok, text: r.ok ? answer.message : answer.error };
  } catch {
    return { good: false, text: "프로그램에 연결할 수 없음" };
  }
}
