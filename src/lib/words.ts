// Looks a Korean text up in the texts of another language: used by the page (src/i18n) and for notices.
export type Texts = Record<string, string>;
type Pattern = { find: RegExp; text: string; weak: boolean };
// Kept for messages from older releases.
const legacyBreak = /(\s*·\s*)/;
const KOREAN = /[가-힣]/;

// Later ones win over earlier ones. What is found nowhere comes back as it is.
export function translator(...from: Texts[]): (text: string) => string {
  const texts = new Map(from.flatMap((one) => Object.entries(one)));
  const size = (s: string) => s.replace(/\{\d\}|\s/g, "").length;
  const patterns: Pattern[] = [...texts].filter(([k]) => /\{\d\}/.test(k)).sort(([a], [b]) => size(b) - size(a)).map(([k, text]) => ({
    find: new RegExp(`^${k.split(/\{\d\}/).map((s) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")).join("([\\s\\S]*?)")}$`),
    text,
    weak: size(k) < 6,
  }));

  // Undefined when nothing fits.
  function look(text: string, deep: number): string | undefined {
    if (!KOREAN.test(text)) return text;
    const whole = texts.get(text);
    if (whole !== undefined) return whole;
    if (deep > 5) return undefined;
    const inner = (part: string): string | undefined => {
      const [, before, middle, after]: string[] = /^([\s.]*)([\s\S]*?)(\s*)$/.exec(part)!;
      const got = look(middle, deep + 1);
      return got === undefined ? undefined : before + got + after;
    };
    let rough: string | undefined; // fits, but with something in it that is nowhere else, such as the name of a backup
    for (const { find, text: into, weak } of patterns) {
      const hit = find.exec(text);
      if (!hit) continue;
      const parts = hit.slice(1).map((p) => ({ p, got: inner(p) }));
      const sure = parts.every(({ got }) => got !== undefined);
      if (!sure && (weak || rough !== undefined)) continue;
      const filled = into.replace(/\{(\d)\}/g, (_, n) => parts[Number(n)]?.got ?? parts[Number(n)]?.p ?? "").replace(/ {2,}/g, " ").trim();
      if (sure && !KOREAN.test(filled)) return filled;
      rough ??= filled;
    }
    const [, mark, rest] = /^([→✓]\s+|[^:]{1,40}:\s+)([\s\S]+)$/.exec(text) ?? [];
    if (rest) {
      const head = KOREAN.test(mark) ? inner(mark.replace(/:\s+$/, "")) : mark.replace(/:\s+$/, "");
      const got = inner(rest);
      if (head !== undefined && got !== undefined) return /:\s+$/.test(mark) ? `${head}: ${got}` : mark + got;
    }
    // Several texts put together: the longest beginning that is a text of its own, then the rest. After that sentence by sentence, or part by part.
    for (const { index, 0: gap } of [...text.matchAll(/\.\s+/g)].reverse()) {
      const head = look(text.slice(0, index), deep + 1), tail = head === undefined ? undefined : look(text.slice(index + gap.length), deep + 1);
      if (head !== undefined && tail !== undefined && !KOREAN.test(head + tail)) return head + gap + tail;
    }
    for (const cut of [/(\.\s+)/, /(?<=[.!?]["')]?)(\s+)/, legacyBreak, /(,\s+)/, /(:\s+)/]) {
      const pieces = text.split(cut);
      if (pieces.length < 2) continue;
      const got = pieces.map((p) => inner(p));
      if (got.every((g) => g !== undefined)) return got.join("");
      if (rough === undefined && got.some((g, i) => g !== undefined && KOREAN.test(pieces[i]))) rough = got.map((g, i) => g ?? pieces[i]).join("");
    }
    if (rough !== undefined) return rough;
    // A particle that only Korean has.
    const bare = /^(.*[^\s])(?:을|를|은|는|이|가|에)$/.exec(text)?.[1];
    return bare && !KOREAN.test(bare.slice(-1)) ? bare : bare ? texts.get(bare) : undefined;
  }

  // Texts about Google Drive serve the other places on the internet too, with the name exchanged.
  const PLACES: [RegExp, string][] = [[/아마존 S3/g, "Amazon S3"], [/네이버 클라우드/g, "NAVER Cloud"], [/백블레이즈 B2/g, "Backblaze B2"], [/와사비/g, "Wasabi"], [/클라우드플레어 R2/g, "Cloudflare R2"], [/마이크로소프트 애저/g, "Microsoft Azure"], [/원드라이브/g, "OneDrive"], [/드롭박스/g, "Dropbox"]];
  const known = (text: string) => {
    const found = look(text, 0);
    if (found !== undefined && !KOREAN.test(found)) return found;
    for (const [name, foreign] of PLACES) for (const [as, back] of [["구글 드라이브", /Google Drive/g], ["드라이브", /(?:Google )?Drive/g]] as const) {
      if (!name.test(text)) continue;
      name.lastIndex = 0;
      const got = look(text.replace(name, as), 0);
      if (got !== undefined && !KOREAN.test(got) && back.test(got)) return got.replace(back, foreign);
    }
    return found;
  };

  return (text) => {
    if (!KOREAN.test(text)) return text;
    const [, before, middle, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!;
    return before + (known(middle) ?? middle) + after;
  };
}

export const permanentName = (name: string) => name.replace(/^복사(?= 저장소 [1-9]\d*$)/, "영구");

// Only for program messages, never names, paths or the values stored in history.
// Older PCs and the activity log still use the original wording.
export function restoreText(text: string): string {
  if (text.includes("복사")) {
    text = text.replace(/^(공용 |대시보드 설정의 |공용 저장소를 백업 저장소와 |백업 파일 \d+개 (?:옮기고|복사하고) )?복사(?= 저장소)/, "$1영구");
    if (text.startsWith("설정 변경 (")) text = text.replace(/([(,] ?)복사(?= 저장소[,)])/, "$1영구");
    text = text.replace(/^((?:공용 )?영구 저장소 (?:등록|변경|삭제|이름 변경|위치 변경(?: 완료)?) )복사(?= 저장소 [1-9]\d*(?:$| → | \())/, "$1영구");
    if (/^(공용 )?영구 저장소 이름 변경 /.test(text)) text = text.replace(/ → 복사(?= 저장소 [1-9]\d*$)/, " → 영구");
    if (text.startsWith("백업 파일 삭제 ")) text = text.replace(/\(복사(?= 저장소 [1-9]\d*\)$)/, "(영구");
  }
  if (!text.includes("훈련")) return text;
  if (text.startsWith("설정 변경 (")) return text.replace("복원 훈련", "복원 테스트");
  const result = /^(복원 훈련 (?:실패|건너뜀) )(.+)$/.exec(text);
  if (result) return result[1].replace("훈련", "테스트") + restoreText(result[2]);
  return text.replace(/^훈련이 꺼졌거나/, "테스트가 꺼졌거나")
    .replace(/^(복원 |지금 |동기화 백업에는 복원 |이미 )?훈련(?= |$|할)/, (_, prefix = "") => prefix + "테스트");
}
