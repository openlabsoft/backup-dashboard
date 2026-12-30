import { type Texts, translator } from "@/lib/words";
import { LANGUAGES } from "./languages";

// The page is written in Korean, and so is what the program answers and has logged. Just before a text is shown it is looked up here by its Korean:
// see jsx-runtime.ts. A text with something filled in, such as "3개", is found by its pattern, "{0}개". scripts/i18n.mjs lists what is not translated yet.
const files = import.meta.glob<{ default: Texts }>("./*.json");
const KEY = "backup-language";
const KOREAN = /[가-힣]/;

export let language = "ko";

// The one chosen here before, or else that of this computer.
function wanted() {
  const known = (id: string | null) => LANGUAGES.find(([l]) => l === id)?.[0];
  try {
    const chosen = known(localStorage.getItem(KEY));
    if (chosen) return chosen;
  } catch { /* the computer's own then */ }
  for (const tag of navigator.languages) {
    const [short] = tag.split("-");
    const near = /^zh-(tw|hk|mo|hant)/i.test(tag) ? "zh-TW" : short === "zh" ? "zh-CN" : short === "pt" ? (/^pt-(pt|ao|mz)/i.test(tag) ? "pt-PT" : "pt-BR") : short === "no" || short === "nn" ? "nb" : short === "tl" ? "fil" : short === "iw" ? "he" : short;
    const found = known(near);
    if (found) return found;
  }
  return "en";
}

// The page loads again in the new language. Where one chose it is open again then: see `chose`.
export function choose(id: string) {
  try { localStorage.setItem(KEY, id); sessionStorage.setItem(KEY, "chosen"); } catch { /* lasts until the page closes */ }
  location.reload();
}

// Whether the page was just loaded again because of that.
export function chose() {
  try { return sessionStorage.getItem(KEY) === "chosen"; } catch { return false; }
}
export function forget() {
  try { sessionStorage.removeItem(KEY); } catch { /* nothing to forget */ }
}

let translate = (text: string) => text;

export async function start() {
  language = wanted();
  document.documentElement.lang = language;
  if (["ar", "fa", "ur", "he"].includes(language)) document.documentElement.dir = "rtl";
  if (language === "ko") return;
  const load = async (id: string): Promise<Texts> => (await files[`./${id}.json`]?.())?.default ?? {};
  translate = translator(...await Promise.all([load("en"), language === "en" ? {} : load(language)]));
  document.title = tr(document.title);
}

export const stepNumber = (n: number) => language === "en" || language === "de" ? tr(`백업 ${n}단계`) : `${n}단계`;

const seen = new Map<string, string>();
export function tr(text: string): string {
  if (language === "ko" || !KOREAN.test(text)) return text;
  let found = seen.get(text);
  if (found === undefined) {
    found = translate(text);
    if (seen.size > 5000) seen.clear();
    seen.set(text, found);
  }
  return found;
}
