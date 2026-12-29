// Looks a Korean text up in the texts of another language: used by the page (src/i18n) and for notices.
export type Texts = Record<string, string>;
type Pattern = { find: RegExp; text: string; weak: boolean };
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
      const [, before, middle, after]: string[] = /^(\s*)([\s\S]*?)(\s*)$/.exec(part)!;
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
      if (sure) return filled;
      rough = filled;
    }
    const [, mark, rest] = /^([→✓]\s+|[^:]{1,40}:\s+)([\s\S]+)$/.exec(text) ?? [];
    if (rest) {
      const head = KOREAN.test(mark) ? inner(mark.replace(/:\s+$/, "")) : mark.replace(/:\s+$/, "");
      const got = inner(rest);
      if (head !== undefined && got !== undefined) return /:\s+$/.test(mark) ? `${head}: ${got}` : mark + got;
    }
    // Several texts put together: sentence by sentence, or part by part.
    for (const cut of [/(?<=[.!?]["')]?)(\s+)/, /(\s*·\s*)/, /(,\s+)/, /(:\s+)/]) {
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

  return (text) => {
    if (!KOREAN.test(text)) return text;
    const [, before, middle, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!;
    return before + (look(middle, 0) ?? middle) + after;
  };
}
