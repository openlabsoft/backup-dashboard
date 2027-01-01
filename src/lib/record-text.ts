import { KINDS, type Diff, type Kind, type Rec } from "./records";
import { permanentName, restoreText } from "./words";

// What is looked through when somebody searches the records: the same text that the page shows in its lines, in the language and at the hours of whoever looks.
export type Say = { tr: (text: string) => string; bytes: (n: number) => string; day: (at: number) => string; date: (at: number) => string; hour: (at: number) => string };

const NAMES = Object.fromEntries(KINDS) as Record<Kind, string>;
const END = { ok: "성공", failed: "실패", off: "취소됨", skipped: "건너뜀", stopped: "중단" };

// Older versions called some things otherwise.
export function oldWords(raw: Rec): Rec {
  return {
    ...raw, text: restoreText(raw.text),
    diff: raw.diff?.map(([label, a, b]) => [restoreText(label), a, b]),
    facts: raw.facts?.map(([label, value]) => {
      const name = restoreText(label);
      return [name, name === "영구 저장소" ? permanentName(value) : value];
    }),
  };
}
const told = ([what, before, after]: Diff, tr: Say["tr"]) => (before === null || after === null ? tr(`${what} 변경`) : `${tr(what)}: ${tr(before || "빈칸")} → ${tr(after || "빈칸")}`);
export const recordLine = ({ diff, step, text }: Rec, tr: Say["tr"]) => (diff?.length ? diff.map((one) => told(one, tr)).join(", ") : step ? `${step}에서 멈춤 ${text}` : text);
export function recordText(rec: Rec, pc: string, say: Say) {
  const at = Date.parse(rec.at);
  return [say.day(at), `${say.date(at)} ${say.hour(at)}`, ...rec.kinds.map((kind) => NAMES[kind]), rec.name, pc, rec.end && END[rec.end], recordLine(rec, say.tr), rec.text, rec.by].join(" ").toLowerCase();
}
