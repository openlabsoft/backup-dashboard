// How wide the page is, in px, or 0 for as wide as the window. Kept in this browser only: every screen is another one.
export const USUAL = 960; // also the narrowest: what is on the page is laid out for it
const KEY = "pageWidth";
let chosen = USUAL;
const listeners = new Set<() => void>();

const known = (value: string | null) => { const n = value === null ? USUAL : Number(value); return n === 0 || n >= USUAL && n < 1e5 ? n : USUAL; };
const wear = () => {
  const { style } = document.documentElement;
  if (chosen === USUAL) style.removeProperty("--page"); else style.setProperty("--page", chosen ? `${chosen}px` : "100%");
};
const tell = () => { wear(); listeners.forEach((l) => l()); };

export const pageWidth = {
  subscribe: (l: () => void) => { listeners.add(l); return () => void listeners.delete(l); },
  get: () => chosen,
  set(next: number) {
    chosen = next;
    try { localStorage.setItem(KEY, String(next)); } catch { /* lasts until the page closes */ }
    tell();
  },
  // Before the page is drawn, so that it does not jump.
  start() {
    try { chosen = known(localStorage.getItem(KEY)); } catch { /* the usual one */ }
    wear();
    addEventListener("storage", (e) => { if (e.key === KEY) { chosen = known(e.newValue); tell(); } }); // changed in another tab
  },
};
