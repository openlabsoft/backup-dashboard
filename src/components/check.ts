import type { CheckUse, RoomView } from "@/lib/types";
import { learn } from "./folder-names";
import { OURS } from "@/lib/virtual-id";
import { to } from "./me";

type Question = { depot?: string; sub?: string; room?: boolean; preview?: boolean; value: string; use: CheckUse; open?: boolean; again?: boolean; job?: string; place?: string; clientId?: unknown; clientSecret?: unknown; form?: Record<string, unknown> };

export type Answer = { good: boolean; text: string; room?: RoomView; temporary?: boolean };

async function tested(question: Question): Promise<Answer> {
  const first = await request(question);
  if (!first.temporary || first.text === "PC와 연결이 끊김") return first;
  return request(question);
}

// Asks the program to test one setting. Nothing is saved.
export async function check(question: Question): Promise<Answer> {
  // Leave the pending state visible even for cached answers and simulated cards.
  if (!question.preview) return tested(question);
  const [result] = await Promise.all([tested(question), new Promise((done) => setTimeout(done, 250))]);
  return result;
}

async function request(question: Question): Promise<Answer> {
  // The settings of a virtual card are never tried out, so there is nothing to ask either.
  if (question.job?.startsWith(OURS) || question.job?.startsWith(`depot-${OURS}`)) return { good: true, text: "정상" };
  const cloud = !!question.depot || ["drive", "client", "s3"].includes(question.use);
  try {
    const r = await fetch(to("/api/check", question), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(question) });
    const answer = await r.json();
    if (question.use === "drive" && r.ok && answer.way) learn(question.job ?? "", question.value, answer.way);
    if (!r.ok && cloud && /에 연결할 수 없음|응답하지 못함|응답이 중간에 끊김|PC와 연결이 끊김/.test(answer.error)) return { good: false, temporary: true, text: answer.error };
    return { good: r.ok, ...(question.room && { room: answer.room }), text: r.ok ? answer.message : answer.error };
  } catch {
    return { good: false, temporary: cloud, text: "프로그램에 연결할 수 없음" };
  }
}
