import { useEffect, useRef, useSyncExternalStore } from "react";
import { tori } from "./fairy";
import { type Theme, theme } from "./theme";

// Their code is fetched only when one of these themes is chosen.
const SCENES: Partial<Record<Theme, () => Promise<{ start: (canvas: HTMLCanvasElement) => () => void }>>> = {
  waves: () => import("./waves"),
  space: () => import("./space"),
  neon: () => import("./neon"),
  retro: () => import("./arcade"),
};
const TILT = 1.6; // degrees

// The card under the mouse leans towards it.
function lean() {
  let card: HTMLElement | null = null;
  const flat = () => { card?.style.removeProperty("--lean"); card = null; };
  const follow = (e: PointerEvent) => {
    const at = e.pointerType === "mouse" && e.target instanceof Element ? e.target.closest<HTMLElement>("main > ul > li") : null;
    if (at !== card) flat();
    if (!at || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    card = at;
    const r = at.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    at.style.setProperty("--lean", `perspective(1500px) rotateX(${(-y * 2 * TILT).toFixed(2)}deg) rotateY(${(x * 2 * TILT).toFixed(2)}deg)`);
  };
  addEventListener("pointermove", follow, { passive: true });
  document.documentElement.addEventListener("pointerleave", flat);
  return () => { flat(); removeEventListener("pointermove", follow); document.documentElement.removeEventListener("pointerleave", flat); };
}

// The moving picture behind the page.
export default function Backdrop() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const chosen = useSyncExternalStore(theme.subscribe, theme.get);
  const scene = SCENES[chosen];
  useEffect(() => {
    if (!scene) return;
    let end: (() => void) | undefined, left = false;
    scene().then(({ start }) => { if (!left && canvas.current) end = start(canvas.current); }).catch(() => { /* no 3D on this computer: the plain colour stays */ });
    const flatten = lean();
    let parties = tori.getView().party; // one for every backup that went well
    const listen = chosen !== "retro" ? undefined : tori.subscribe(() => {
      if (tori.getView().party > parties) import("./arcade").then(({ chime }) => chime()).catch(() => { /* no sound here */ });
      parties = tori.getView().party;
    });
    return () => { left = true; flatten(); listen?.(); end?.(); };
  }, [scene, chosen]);
  return scene ? <canvas key={chosen} ref={canvas} aria-hidden="true" style={{ position: "fixed", inset: 0, zIndex: -1, width: "100%", height: "100%" }} /> : null;
}
