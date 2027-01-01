import { tr } from "@/i18n";
import type { ExploreEntry } from "@/lib/explore-types";
import { explain } from "../explain";
import { fetchFile } from "../fetch-file";
import { may } from "../me";
import { drawDownload } from "../transfers";

// Downloading the chosen backup files with this browser, by the same way and right as in the bubble of an egg. A folder that is no backup is left out.
export function whyFetch({ file, no }: ExploreEntry): string {
  if (!may("admin")) return "권한 없음";
  if (!file) return no?.copy ?? "처리 실패";
  if (file.sync) return "동기화 백업은 내려받기 없음";
  return no?.copy ?? (file.copy || file.main ? "" : "백업 기록으로 확인할 수 없음");
}

const going = new Set<string>();
const get = (pc: string, { file, path }: ExploreEntry, ...tell: [((stop: () => Promise<unknown>) => void)?, ((share: number) => void)?]) => {
  const { card, copy, main, place, name } = file!, key = `${pc} ${path}`;
  if (going.has(key)) return Promise.reject(new Error("내려받는 중"));
  going.add(key);
  return fetchFile(pc, card.id, copy ? { copyFrom: place, stored: name } : { main: main!, place, stored: name }, ...tell).finally(() => going.delete(key));
};

// on: where it says how it goes. From then on the browser shows it.
export async function fetchOne(pc: string, one: ExploreEntry, on: () => HTMLElement) {
  try {
    explain(on(), "내려받기 준비 중");
    await get(pc, one, () => explain(on(), "내려받기 시작"));
    explain(on(), "내려받기 완료");
  } catch (e) { explain(on(), (e as Error).message, 2500, 420, true); }
}

// One after the other: a browser has only a few connections to one address, and with all of them taken the page would stand still.
let runs = 0;
export async function fetchMany(pc: string, all: ExploreEntry[]) {
  const id = `fetch ${++runs}`, of = all.length, why = new Set<string>();
  let nth = 1, done = 0, share = 0, stopped = false, halt: (() => Promise<unknown>) | undefined;
  const draw = (text?: string) => drawDownload(id, { name: all[nth - 1].name, stop: async () => { stopped = true; await halt?.(); } }, { nth, of, share: (nth - 1 + share) / of, ...(text !== undefined && { ended: { good: done === of, text, at: new Date().toISOString() } }) }, !stopped && done < of);
  for (const [i, one] of all.entries()) {
    if (stopped) break;
    nth = i + 1;
    share = 0;
    halt = undefined;
    draw();
    try {
      await get(pc, one, (stop) => { halt = stop; if (stopped) void stop(); }, (now) => { share = now; draw(); });
      done++;
    } catch (e) { if (!stopped) why.add((e as Error).message); }
  }
  const failed = of - done;
  draw(stopped ? [tr("취소됨"), done ? tr(`${done}개 내려받기 완료`) : ""].filter(Boolean).join(", ") : [!failed ? tr("내려받기 완료") : done ? tr(`${done}개 내려받기 완료`) : "", failed ? tr(`${failed}개 실패`) : ""].filter(Boolean).join(", ") + (why.size ? ` (${[...why].map(tr).join(", ")})` : ""));
}
