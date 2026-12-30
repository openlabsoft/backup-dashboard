export const TRAVEL = 1200; // ms

// Goes to something on the page at a speed one can follow: slowly at first and at the end. Whoever scrolls meanwhile takes over. `over`: once it is there, or was stopped.
export function travel(to: HTMLElement, over?: () => void) {
  const place = () => {
    const { top, height } = to.getBoundingClientRect();
    return top - (height < innerHeight - 80 ? (innerHeight - height) / 2 : 40);
  };
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    scrollBy({ top: place(), behavior: "instant" });
    return over?.();
  }
  let stopped = false;
  const stop = () => { stopped = true; };
  const events = ["wheel", "touchstart", "keydown", "pointerdown"];
  events.forEach((e) => addEventListener(e, stop, { once: true, passive: true }));
  const begun = performance.now(), from = scrollY;
  const step = () => {
    const part = Math.min(1, (performance.now() - begun) / TRAVEL);
    const eased = part < 0.5 ? 4 * part ** 3 : 1 - (2 - 2 * part) ** 3 / 2;
    if (!stopped) scrollTo({ top: from + (scrollY + place() - from) * eased, behavior: "instant" });
    if (part < 1 && !stopped) return void requestAnimationFrame(step);
    events.forEach((e) => removeEventListener(e, stop));
    over?.();
  };
  requestAnimationFrame(step);
}
