// Lets the edges of a popup be pulled like those of a window.
export const EDGES = ["n", "s", "w", "e", "nw", "ne", "sw", "se"] as const;
const ROOM = 8; // kept free between it and the edge of the screen
const small = () => innerWidth <= 700; // there it fills the screen

// Opens it as big as it was left. The first time it covers most of the screen, and is higher when that is what it takes to see all of its lists at once.
export function fit(box: HTMLElement, name: string) {
  if (small()) return;
  try {
    const { width, height } = JSON.parse(localStorage.getItem(name) ?? "null") as { width: number; height: number };
    if (width > 0 && height > 0) return Object.assign(box.style, { width: `${width}px`, height: `${height}px` });
  } catch { /* not pulled yet */ }
  const hidden = Math.max(0, ...[...box.querySelectorAll("[data-list]")].map((list) => list.scrollHeight - list.clientHeight));
  if (hidden) box.style.height = `${box.offsetHeight + hidden}px`;
}

function place(box: HTMLElement, x: number, y: number, visibleHeight: number) {
  const width = Math.min(document.documentElement.clientWidth, document.body.getBoundingClientRect().right);
  const left = Math.max(ROOM, Math.min(x, width - box.offsetWidth - ROOM));
  const top = Math.max(ROOM, Math.min(y, innerHeight - visibleHeight - ROOM));
  Object.assign(box.style, { margin: "0", right: "auto", bottom: "auto", left: left + "px", top: top + "px" });
}

export function drag(e: React.PointerEvent<HTMLElement>, box: HTMLElement) {
  if (small() || e.pointerType !== "mouse" || e.button || (e.target as Element).closest("button")) return;
  e.preventDefault();
  const band = e.currentTarget, x = e.clientX - box.offsetLeft, y = e.clientY - box.offsetTop;
  band.setPointerCapture(e.pointerId);
  const move = (to: PointerEvent) => {
    if (to.pointerId === e.pointerId && !small()) place(box, to.clientX - x, to.clientY - y, band.offsetHeight);
  };
  band.addEventListener("pointermove", move);
  band.addEventListener("lostpointercapture", () => band.removeEventListener("pointermove", move), { once: true });
}

// Keep the title in reach during a drag and bring the whole popup back on viewport changes.
export function watchBounds(box: HTMLElement, sized?: string) {
  let mobile = small();
  const resize = () => {
    const wasMobile = mobile;
    mobile = small();
    if (mobile) {
      Object.assign(box.style, { margin: "", inset: "", maxWidth: "", maxHeight: "", width: "", height: "" });
      return;
    }
    if (wasMobile && sized) fit(box, sized);
    if (!box.style.left) return;
    box.style.maxWidth = box.style.maxHeight = "";
    place(box, box.offsetLeft, box.offsetTop, box.offsetHeight);
  };
  window.addEventListener("resize", resize);
  return () => window.removeEventListener("resize", resize);
}

export function pull(e: React.PointerEvent<HTMLElement>, box: HTMLElement, edge: string, name: string) {
  if (e.button) return;
  e.preventDefault();
  const handle = e.currentTarget, from = box.getBoundingClientRect(), { clientX, clientY } = e;
  const { minWidth, minHeight } = getComputedStyle(box);
  // From here on it stays where it is: only the side that is pulled moves.
  Object.assign(box.style, { margin: "0", maxWidth: "none", maxHeight: "none", left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });
  handle.setPointerCapture(e.pointerId);
  const side = (start: number, end: number, by: number, least: number, room: number, low: boolean, high: boolean) => [
    low ? Math.max(ROOM, Math.min(start + by, end - least)) : start,
    high ? Math.min(room - ROOM, Math.max(end + by, start + least)) : end,
  ];
  const move = (to: PointerEvent) => {
    const [left, right] = side(from.left, from.right, to.clientX - clientX, parseFloat(minWidth) || 420, innerWidth, edge.includes("w"), edge.includes("e"));
    const [top, bottom] = side(from.top, from.bottom, to.clientY - clientY, parseFloat(minHeight) || 360, innerHeight, edge.startsWith("n"), edge.startsWith("s"));
    Object.assign(box.style, { left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px` });
  };
  const stop = () => {
    handle.removeEventListener("pointermove", move);
    try { localStorage.setItem(name, JSON.stringify({ width: box.offsetWidth, height: box.offsetHeight })); } catch { /* only for now */ }
  };
  handle.addEventListener("pointermove", move);
  handle.addEventListener("lostpointercapture", stop, { once: true });
}
