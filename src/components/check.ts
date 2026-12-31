import type { CheckUse, RoomView } from "@/lib/types";
import { learn } from "./folder-names";
import { to } from "./me";
import { OURS } from "./pretend-state";
import { answer as drawn } from "./pretend";

type Question = { room?: boolean; preview?: boolean; value: string; use: CheckUse; open?: boolean; again?: boolean; job?: string; place?: string; clientId?: unknown; clientSecret?: unknown; form?: Record<string, unknown> };

// Asks the program to test one setting. Nothing is saved.
export async function check(question: Question): Promise<{ good: boolean; text: string; room?: RoomView }> {
  // Leave the pending state visible even for cached answers and simulated cards.
  if (!question.preview) return request(question);
  const [result] = await Promise.all([request(question), new Promise((done) => setTimeout(done, 250))]);
  return result;
}

async function request(question: Question): Promise<{ good: boolean; text: string; room?: RoomView }> {
  if (drawn("/api/check", "POST", question) || question.job?.startsWith(`depot-${OURS}`)) return { good: true, text: "정상" };
  try {
    const r = await fetch(to("/api/check", question), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(question) });
    const answer = await r.json();
    if (question.use === "drive" && r.ok && answer.way) learn(question.job ?? "", question.value, answer.way);
    return { good: r.ok, ...(question.room && { room: answer.room }), text: r.ok ? answer.message : answer.error };
  } catch {
    return { good: false, text: "프로그램에 연결할 수 없음" };
  }
}
