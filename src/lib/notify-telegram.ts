import { Final, need, post, refused } from "./notify-base";
import { read } from "./store";
import type { TelegramWay } from "./types";
import { text } from "./validate";

const BOT = /^\d{5,15}:[\w-]{30,60}$/;
const bot = async (token: string, what: string, body: unknown) => {
  const r = await post("텔레그램", `https://api.telegram.org/bot${token}/${what}`, body);
  let answer: { ok?: boolean; description?: string; result?: unknown } = {};
  try { answer = JSON.parse(r.body); } catch { /* told by the status */ }
  if (r.ok && answer.ok) return answer.result;
  if (r.status === 401 || r.status === 404) throw new Final("텔레그램 봇 토큰이 맞지 않습니다.");
  if (r.status === 403) throw new Final("텔레그램 봇이 대화방에 보낼 수 없습니다. 봇에게 먼저 말을 걸거나 봇을 대화방에 넣으세요.");
  if (r.status === 400 && /chat not found/i.test(answer.description ?? "")) throw new Final("텔레그램 대화방을 찾을 수 없습니다. 대화방 번호를 확인하세요.");
  throw refused("텔레그램", r.status);
};

// Without the number of a chat, the one that wrote to the bot last is taken.
export async function readTelegram(body: Record<string, unknown>): Promise<Omit<TelegramWay, "on">> {
  const old = (await read()).notify?.telegram;
  const token = text(body.token) || old?.token || need("봇 토큰을 입력하세요.");
  if (!BOT.test(token)) throw new Error("봇 토큰이 올바르지 않습니다. 예: 123456789:글자");
  const typed = text(body.chat);
  if (typed) {
    if (!/^(-?\d{1,20}|@\w{4,40})$/.test(typed)) throw new Error("대화방 번호가 올바르지 않습니다. 비워 두면 저절로 찾습니다.");
    return { token, chat: typed };
  }
  const news = (await bot(token, "getUpdates", { limit: 100 })) as { message?: { chat?: { id: number } }; channel_post?: { chat?: { id: number } }; my_chat_member?: { chat?: { id: number } } }[];
  const chat = news.map((n) => (n.message ?? n.channel_post ?? n.my_chat_member)?.chat?.id).findLast((id) => id !== undefined);
  if (chat === undefined) throw new Error("텔레그램에서 봇에게 아무 말이나 먼저 보낸 뒤 다시 저장하세요.");
  return { token, chat: String(chat) };
}

export const sendTelegram = async (to: TelegramWay, words: string) =>
  void (await bot(to.token, "sendMessage", { chat_id: to.chat, text: words.slice(0, 4000), link_preview_options: { is_disabled: true } }));
