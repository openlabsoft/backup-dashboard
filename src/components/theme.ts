// Which colours the page wears. Kept in this browser only.
export type Theme = "plain" | "white" | "base" | "night" | "glass" | "waves" | "space" | "neon" | "retro" | "forest" | "hanji" | "blueprint" | "sky" | "snow";

// heavy: takes several times the work of the plain ones to draw: a picture that moves, or glass.
export const THEMES: { id: Theme; name: string; heavy?: true }[] = [
  { id: "base", name: "기본" },
  { id: "white", name: "흰색" },
  { id: "plain", name: "남보라색" },
  { id: "night", name: "다크 모드" },
  { id: "glass", name: "리퀴드 글라스", heavy: true },
  { id: "waves", name: "블록 물결", heavy: true },
  { id: "space", name: "우주", heavy: true },
  { id: "neon", name: "네온", heavy: true },
  { id: "retro", name: "레트로" },
  { id: "forest", name: "어두운 녹색" },
  { id: "hanji", name: "한지" },
  { id: "blueprint", name: "설계도" },
  { id: "sky", name: "맑은 하늘", heavy: true },
  { id: "snow", name: "눈 내리는 산", heavy: true },
];

const KEY = "theme";
let chosen: Theme = "base";
const listeners = new Set<() => void>();

const wear = () => { document.documentElement.dataset.theme = chosen; };
const known = (value: string | null): Theme => THEMES.find((t) => t.id === value)?.id ?? "base";
const tell = () => { wear(); listeners.forEach((l) => l()); };

export const theme = {
  subscribe: (l: () => void) => { listeners.add(l); return () => void listeners.delete(l); },
  get: () => chosen,
  set(next: Theme) {
    chosen = next;
    try { localStorage.setItem(KEY, next); } catch { /* lasts until the page closes */ }
    tell();
  },
  // Before the page is drawn, so that it does not blink.
  start() {
    try { chosen = known(localStorage.getItem(KEY)); } catch { /* the usual one */ }
    wear();
    addEventListener("storage", (e) => { if (e.key === KEY) { chosen = known(e.newValue); tell(); } }); // changed in another tab
  },
};
