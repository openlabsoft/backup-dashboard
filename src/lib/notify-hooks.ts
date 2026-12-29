import { NAME, post, refused, type Way } from "./notify-base";
import type { Words } from "./notify-words";
import type { HookName } from "./types";

// Slack, Discord, Teams and others: a message goes to a secret address.
export const isHook = (way: Way): way is HookName => way === "slack" || way === "discord" || way === "teams" || way === "webhook";
const PLACES: Partial<Record<HookName, RegExp>> = {
  slack: /^https:\/\/hooks\.slack(-gov)?\.com\/\S+$/,
  discord: /^https:\/\/((ptb|canary)\.)?discord(app)?\.com\/api\/(v\d+\/)?webhooks\/\S+$/,
  teams: /^https:\/\/\S+$/,
};
export function readHook(way: HookName, url: string) {
  if (!url) return "";
  if (url.length > 2000 || !URL.canParse(url) || !(PLACES[way] ?? /^https?:\/\/\S+$/).test(url)) throw new Error(`${NAME[way]} 주소가 올바르지 않습니다. 받아 온 주소를 그대로 붙여 넣으세요.`);
  return url;
}

const PAYLOAD: Record<HookName, (w: Words) => unknown> = {
  slack: (w) => ({ text: w.long.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").slice(0, 3500) }),
  discord: (w) => ({ content: w.long.slice(0, 1900), allowed_mentions: { parse: [] } }),
  // Only cards come through at Teams.
  teams: (w) => ({ type: "message", attachments: [{ contentType: "application/vnd.microsoft.card.adaptive", contentUrl: null, content: {
    $schema: "http://adaptivecards.io/schemas/adaptive-card.json", type: "AdaptiveCard", version: "1.2",
    body: w.long.split("\n").map((line, i) => ({ type: "TextBlock", text: line.slice(0, 2000), wrap: true, ...(i ? { spacing: "Small" } : { weight: "Bolder", size: "Medium" }) })),
  } }] }),
  webhook: (w) => ({ title: w.title, text: w.long, ok: w.ok, backup: w.name }),
};

export async function sendHook(way: HookName, url: string, words: Words) {
  const r = await post(NAME[way], url, PAYLOAD[way](words));
  if (!r.ok) throw refused(NAME[way], r.status);
}
