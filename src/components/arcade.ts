import { play } from "./play";

const DOT = 4; // screen pixels to a dot
// A letter is a colour, a space is nothing.
const INK: Record<string, string> = { y: "#ffd23f", o: "#c98a12", h: "#fff6c9" };
const COIN = [[" yyyy ", "yhyyyo", "yhyyyo", "yhyyyo", "yhyyyo", "yhyyyo", " yooo "], ["  yy  ", " yhyo ", " yhyo ", " yhyo ", " yhyo ", " yhyo ", "  oo  "], ["  y   ", "  yo  ", "  yo  ", "  yo  ", "  yo  ", "  yo  ", "  o   "], ["  yy  ", " yhyo ", " yhyo ", " yhyo ", " yhyo ", " yhyo ", "  oo  "]];

// The background of the theme "레트로": a small game of dots that plays itself.
export function start(canvas: HTMLCanvasElement) {
  const g = canvas.getContext("2d")!;
  canvas.style.imageRendering = "pixelated";
  let w = 1, h = 1;
  const box = (color: string, x: number, y: number, wide: number, tall: number) => { g.fillStyle = color; g.fillRect(Math.round(x), Math.round(y), wide, tall); };
  const print = (rows: string[], x: number, y: number) => rows.forEach((row, j) => [...row].forEach((c, i) => { if (c !== " ") box(INK[c], x + i, y + j, 1, 1); }));
  const stars = Array.from({ length: 150 }, (_, i) => ({ x: (i * 73.7) % 997 / 997, y: (i * 41.3) % 503 / 503, beat: i % 7 }));
  const hills = (color: string, base: number, high: number, step: number, move: number) => {
    for (let x = 0; x < w; x += 2) {
      const at = Math.floor((x + move) / 2) * 2;
      const y = Math.round((Math.sin(at / step) + Math.sin(at / (step * 0.43) + 2) * 0.5) * high / 4) * 4;
      box(color, x, base - y, 2, h);
    }
  };
  const ground = () => h - 20;

  return play(() => {
    canvas.width = w = Math.ceil(innerWidth / DOT);
    canvas.height = h = Math.ceil(innerHeight / DOT);
  }, (t) => {
    ["#120c33", "#1a1147", "#26185c", "#3a2272", "#5a2f86"].forEach((tone, i) => box(tone, 0, (h * i) / 5, w, Math.ceil(h / 5) + 1));
    stars.forEach((s) => { if ((Math.floor(t * 2) + s.beat) % 7) box(s.beat % 3 ? "#cfd6ff" : "#ffe9a8", s.x * w, s.y * h * 0.7, 1, 1); });
    for (let i = -13; i <= 13; i++) { const half = Math.floor(Math.sqrt(13 * 13 - i * i)); box("#ffe9a8", w - 46 - half, 40 + i, half * 2, 1); }
    box("#e5c878", w - 52, 34, 4, 3); box("#e5c878", w - 42, 43, 5, 4); box("#e5c878", w - 46, 32, 2, 2);
    hills("#2b1a63", h * 0.72, 22, 46, t * 3);
    hills("#241250", h * 0.84, 16, 27, t * 7);
    const go = t * 26;
    // Trees behind the road.
    for (let i = Math.floor(go * 0.6 / 44); i * 44 - go * 0.6 < w; i++) {
      const x = i * 44 - go * 0.6 + ((i * 17) % 13), tall = 14 + ((i * 7) % 9);
      box("#4b2c2f", x + 6, ground() - 8, 3, 8);
      box("#1d6b5a", x, ground() - tall - 4, 15, tall - 2); box("#26917a", x + 2, ground() - tall - 7, 10, 6); box("#3fb894", x + 3, ground() - tall - 5, 3, 2);
    }
    // The road of bricks.
    box("#59c36a", 0, ground(), w, 3); box("#2f8f4e", 0, ground() + 3, w, 1);
    for (let row = 0; row < 4; row++) for (let x = -((go + row * 6) % 12) - 12; x < w; x += 12) { box("#a4552f", x, ground() + 4 + row * 4, 11, 3); box("#d07a45", x, ground() + 4 + row * 4, 11, 1); box("#5a2a1c", x + 11, ground() + 4 + row * 4, 1, 4); }
    // Coins over the road.
    const gap = 96;
    for (let i = Math.floor(go / gap); i * gap - go < w; i++) print(COIN[Math.floor(t * 8 + i) % 4], i * gap - go + gap / 2, ground() - 34);
  }, () => { canvas.style.imageRendering = ""; });
}
