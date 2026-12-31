const FRAME = 1000 / 30; // ms between two pictures

type Mouse = { x: number; y: number; over: boolean }; // -1 to 1, up is 1

// Draws a picture behind the page 30 times a second, and not at all while nobody can see it or when Windows is set to show less movement.
// Returns what ends it.
export function play(size: () => void, draw: (seconds: number, mouse: Mouse) => void, dispose: () => void) {
  const mouse: Mouse = { x: 0, y: 0, over: false };
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  let last = 0, frame = 0;
  const loop = (at: number) => {
    frame = 0;
    if (document.hidden || calm.matches) return;
    if (at - last >= FRAME - 2) { last = at; draw(at / 1000, mouse); }
    frame = requestAnimationFrame(loop);
  };
  const go = () => {
    if (document.hidden || calm.matches) { cancelAnimationFrame(frame); frame = 0; }
    else if (!frame) frame = requestAnimationFrame(loop);
  };
  const fit = () => { size(); draw((last || 4000) / 1000, mouse); };
  const follow = (e: PointerEvent) => { mouse.x = (e.clientX / innerWidth) * 2 - 1; mouse.y = 1 - (e.clientY / innerHeight) * 2; mouse.over = true; };
  const leave = () => { mouse.over = false; };
  fit();
  go();
  addEventListener("resize", fit);
  addEventListener("pointermove", follow, { passive: true });
  document.documentElement.addEventListener("pointerleave", leave);
  document.addEventListener("visibilitychange", go);
  calm.addEventListener("change", go);
  return () => {
    cancelAnimationFrame(frame);
    removeEventListener("resize", fit);
    removeEventListener("pointermove", follow);
    document.documentElement.removeEventListener("pointerleave", leave);
    document.removeEventListener("visibilitychange", go);
    calm.removeEventListener("change", go);
    dispose();
  };
}
