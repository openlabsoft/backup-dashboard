// Every language of the page, by its own name. What a language lacks comes in English.
export const LANGUAGES: [id: string, name: string][] = [
  ["ko", "한국어"], ["en", "English"], ["ja", "日本語"], ["zh-CN", "简体中文"], ["zh-TW", "繁體中文"], ["es", "Español"], ["pt-BR", "Português (Brasil)"], ["pt-PT", "Português (Portugal)"],
  ["fr", "Français"], ["de", "Deutsch"], ["it", "Italiano"], ["ru", "Русский"], ["uk", "Українська"], ["be", "Беларуская"], ["pl", "Polski"], ["cs", "Čeština"],
  ["sk", "Slovenčina"], ["hr", "Hrvatski"], ["sr", "Српски"], ["bg", "Български"], ["ro", "Română"],
  ["hu", "Magyar"], ["el", "Ελληνικά"], ["sq", "Shqip"], ["nl", "Nederlands"], ["sv", "Svenska"], ["da", "Dansk"], ["nb", "Norsk"], ["fi", "Suomi"], ["ca", "Català"],
  ["tr", "Türkçe"], ["az", "Azərbaycanca"], ["kk", "Қазақша"], ["uz", "Oʻzbekcha"], ["mn", "Монгол"], ["ka", "ქართული"], ["hy", "Հայերեն"], ["ar", "العربية"],
  ["fa", "فارسی"], ["ur", "اردو"], ["he", "עברית"], ["hi", "हिन्दी"], ["bn", "বাংলা"], ["pa", "ਪੰਜਾਬੀ"], ["ta", "தமிழ்"], ["te", "తెలుగు"],
  ["mr", "मराठी"], ["th", "ไทย"], ["vi", "Tiếng Việt"], ["id", "Bahasa Indonesia"], ["ms", "Bahasa Melayu"], ["fil", "Filipino"], ["sw", "Kiswahili"], ["af", "Afrikaans"],
  ["gu", "ગુજરાતી"], ["kn", "ಕನ್ನಡ"], ["ml", "മലയാളം"], ["my", "မြန်မာ"], ["am", "አማርኛ"], ["ha", "Hausa"], ["yo", "Yorùbá"], ["ne", "नेपाली"], ["si", "සිංහල"], ["km", "ខ្មែរ"],
];

// The one of them for the name of a language as a browser or an operating system writes it: ko-KR, zh-Hant-TW, pt_PT.UTF-8.
export function languageOf(name: string): string | undefined {
  const tag = name.replace(/[.@].*$/, "").replaceAll("_", "-"), short = tag.split("-")[0].toLowerCase();
  const near = /^zh-(tw|hk|mo|hant|cht)/i.test(tag) ? "zh-TW" : short === "zh" ? "zh-CN" : short === "pt" ? (/^pt-(pt|ao|mz)/i.test(tag) ? "pt-PT" : "pt-BR") : short === "no" || short === "nn" ? "nb" : short === "tl" ? "fil" : short === "iw" ? "he" : short;
  return LANGUAGES.find(([id]) => id === near)?.[0];
}

// That of the operating system the program runs on, as it was found last: see lookOsLanguage in notify.ts.
let now = "en";
export const osLanguage = () => now;
export const setOsLanguage = (id: string) => { now = id; };
