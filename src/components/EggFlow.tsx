import { Component, createContext, useContext, useEffect, useState, type ReactNode } from "react";
import styles from "./Eggs.module.css";

const duration = 400, fade = 130;

// Keep the card row mounted for the last picture to fade out.
export function useEggRow(count: number | null) {
  const present = !!count;
  const [shown, setShown] = useState(present);
  useEffect(() => {
    if (present === shown) return;
    const timer = window.setTimeout(() => setShown(present), present ? 0 : fade);
    return () => window.clearTimeout(timer);
  }, [present, shown]);
  return present || (shown && !matchMedia("(prefers-reduced-motion: reduce)").matches);
}

const Held = createContext<Map<string, number> | null>(null);

// At the lower right, above the age and beside the size: it covers neither. A longer one goes a little further out.
const Y = 10.5;
export function EggNumber({ id, nth }: { id?: string; nth: number }) {
  const held = useContext(Held);
  const n = (id ? held?.get(id) : undefined) ?? nth;
  if (!n) return null;
  const long = String(n).length, x = 13.5 + long;
  return <><circle className={styles.dot} cx={x} cy={Y} r={4 + long * 1.5} /><text className={styles.number} data-ordinal={n} x={x} y={Y + 3}>{n}</text></>;
}

// still: with another one of these it is another part of the list that is shown, so nothing moves.
type Props = { still?: string; shelf?: boolean; className: string; ids: string[]; children: ReactNode };
type State = { held: Map<string, number> | null };
type Position = { x: number; y: number; opacity: number; number: number; svg: SVGSVGElement };
type Snapshot = Map<string, Position> | null;

// Read the visible positions before React changes the grid, including any unfinished translations.
export default class EggFlow extends Component<Props, State, Snapshot> {
  state: State = { held: null };
  private box!: HTMLElement;
  private attach = (el: HTMLElement | null) => { if (el) this.box = el; };
  private moving = new Set<Animation>();

  private items() {
    return Array.from(this.box.querySelectorAll<HTMLElement | SVGSVGElement>("[data-backup],figure[data-lies]"),
      el => ({ el, id: (el.dataset.backup ?? el.dataset.lies)! }));
  }

  getSnapshotBeforeUpdate(prev: Props): Snapshot {
    const { ids, still } = this.props;
    if (prev.still !== still) return null;
    if (prev.ids === ids || (ids.length === prev.ids.length && ids.every((id, i) => prev.ids[i] === id))) return null;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
    // A fresh backup at the front still uses the usual laying animation.
    if (!this.moving.size && ids.length) {
      const next = new Set(ids);
      if (!prev.ids.some(id => !next.has(id)) || (ids.length >= prev.ids.length && !prev.ids.includes(ids[0]))) return null;
    }
    const before = new Map<string, Position>();
    const box = this.box.getBoundingClientRect();
    for (const { el, id } of this.items()) {
      const svg = el instanceof SVGSVGElement ? el : el.querySelector("svg")!;
      const rect = svg.getBoundingClientRect();
      if (rect.width) before.set(id, {
        x: rect.left - box.left, y: rect.top - box.top, opacity: Number(getComputedStyle(el).opacity),
        number: Number(svg.querySelector("[data-ordinal]")?.getAttribute("data-ordinal")), svg,
      });
    }
    return before;
  }

  componentDidUpdate(_: Props, __: State, before: Snapshot) {
    if (!before?.size) return;
    this.stop();
    const box = this.box.getBoundingClientRect();
    const items = this.items().map(({ el, id }) => {
      const rect = (el instanceof SVGSVGElement ? el : el.querySelector("svg")!).getBoundingClientRect();
      return { el, id, x: rect.left - box.left, y: rect.top - box.top };
    });
    const held = new Map<string, number>();
    for (const { el, id, x, y } of items) {
      // Finish the initial stagger before moving, even if the grid was just opened.
      el.setAttribute("data-arrived", "");
      const old = before.get(id);
      if (!old) {
        held.set(id, 0);
        this.play(el, [{ transform: "scale(.75)" }, { transform: "none" }], 300, 100);
        continue;
      }
      before.delete(id);
      const dx = old.x - x, dy = old.y - y;
      held.set(id, old.number || 0);
      if (dx || dy) {
        const frames: Keyframe[] = [{ transform: `translate(${dx}px,${dy}px)` }];
        if (Math.abs(dy) > 20 && Math.abs(dx) > 30) {
          // Cross the row boundary at its ends, without passing over the intervening eggs.
          const step = Math.sign(dx) * 22;
          frames.push(
            { offset: .48, transform: `translate(${dx + step}px,${dy - 8}px)` },
            { offset: .52, transform: `translate(${-step}px,8px)` },
          );
        }
        frames.push({ transform: "translate(0,0)" });
        this.play(el, frames, fade, duration - fade);
      }
    }
    // Only the departing picture remains outside layout. It cannot take clicks or focus.
    for (const { svg, x, y, opacity } of before.values()) {
      const ghost = svg.cloneNode(true) as SVGSVGElement;
      ghost.removeAttribute("data-backup");
      ghost.setAttribute("aria-hidden", "true");
      ghost.querySelector("[tabindex]")?.removeAttribute("tabindex");
      ghost.setAttribute("data-arrived", "");
      Object.assign(ghost.style, { position: "absolute", pointerEvents: "none", left: x + "px", top: y + "px" });
      this.box.append(ghost);
      const out = ghost.animate([{ opacity }, { opacity: 0, transform: "scale(.6)" }], { duration: fade, fill: "forwards" });
      out.onfinish = () => ghost.remove();
    }
    if (this.moving.size || this.state.held) this.setState({ held: this.moving.size ? held : null });
  }

  private play(el: Element, frames: Keyframe[], delay: number, ms: number) {
    const animation = el.animate(frames, { delay, duration: ms, fill: "backwards", easing: "ease-in-out" });
    this.moving.add(animation);
    animation.onfinish = () => {
      if (this.moving.delete(animation) && !this.moving.size) this.setState({ held: null });
    };
  }

  private stop() {
    for (const a of this.moving) a.cancel();
    this.moving.clear();
  }

  componentWillUnmount() { this.stop(); }

  render() {
    const Box = this.props.shelf ? "li" : "div";
    return <Box ref={this.attach} className={this.props.className} style={{ position: "relative" }}>
      <Held.Provider value={this.state.held}>{this.props.children}</Held.Provider>
    </Box>;
  }
}
