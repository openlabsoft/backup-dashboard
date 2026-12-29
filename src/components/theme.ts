// Which colours the page wears. Kept in this browser only.
export type Theme = "plain" | "white" | "base" | "night" | "glass" | "waves" | "space" | "neon" | "retro";

// heavy: takes several times the work of the plain ones to draw: a picture that moves, or glass.
export const THEMES: { id: Theme; name: string; about: string; heavy?: true }[] = [
  { id: "base", name: "연녹색", about: "기본 테마" },
  { id: "white", name: "흰색", about: "흰 바탕에 회색과 옅은 남보라" },
  { id: "plain", name: "남보라색", about: "흰 바탕에 보라" },
  { id: "night", name: "어둡게", about: "게임 편집기 같은 회색" },
  { id: "glass", name: "리퀴드 글라스", about: "비치고 볼록한 유리", heavy: true },
  { id: "waves", name: "블록 물결", about: "입체 블록이 물결침", heavy: true },
  { id: "space", name: "우주", about: "별과 빛나는 구슬", heavy: true },
  { id: "neon", name: "네온", about: "비 오는 밤거리", heavy: true },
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
