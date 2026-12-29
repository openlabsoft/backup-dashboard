// Which colours the page wears. Kept in this browser only.
export type Theme = "base" | "night" | "glass" | "waves" | "space" | "neon" | "retro";

export const THEMES: { id: Theme; name: string; about: string }[] = [
  { id: "base", name: "밝게", about: "처음부터 쓰던 색" },
  { id: "night", name: "어둡게", about: "차분한 검정" },
  { id: "glass", name: "리퀴드 글라스", about: "비치고 볼록한 유리" },
  { id: "waves", name: "블록 물결", about: "입체 블록이 물결침" },
  { id: "space", name: "우주", about: "별과 빛나는 구슬" },
  { id: "neon", name: "네온", about: "비 오는 밤거리" },
  { id: "retro", name: "레트로", about: "옛날 오락실 (끝나면 소리)" },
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
