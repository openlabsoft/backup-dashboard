import { type RefObject, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import styles from "./NameTags.module.css";

// While an egg is dragged its file name stands over it, and over every other egg in sight whose file is called the same, also of other cards and stores.
// It is only there to be seen: no file is ever taken for another one because of it. An egg tells its file in data-file.
// `into`: a layer above an open popup. `ghost`: what follows the pointer; `text`: what stands over it; `name`: which eggs are marked as well; `from`: the one that was taken, which is dimmed and needs none.
const EDGE = 8, GAP = 4, AGAIN = 400; // px, px, ms after which eggs that came meanwhile are marked too
type Box = { left: number; top: number; width: number; height: number };
const meets = (a: Box, b: Box) => a.left < b.left + b.width + GAP && b.left < a.left + a.width + GAP && a.top < b.top + b.height + GAP && b.top < a.top + a.height + GAP;
const put = (tag: HTMLElement, { left, top }: Box, stem: number, middle: number) => {
  tag.style.translate = `${Math.round(left)}px ${Math.round(top)}px`;
  tag.style.setProperty("--stem", `${Math.round(stem)}px`);
  tag.style.setProperty("--at", `${Math.round(middle - left)}px`);
};
// Over its egg, but never cut off at the side of the window.
const over = (tag: HTMLElement, egg: DOMRect): Box => {
  const { offsetWidth: width, offsetHeight: height } = tag;
  return { left: Math.max(EDGE, Math.min(egg.left + egg.width / 2 - width / 2, document.documentElement.clientWidth - width - EDGE)), top: egg.top - height - GAP, width, height };
};
// Not one that is folded away, or under something else.
const inSight = (egg: Element, { left, top, width, height }: DOMRect) => {
  const hit = width && height ? document.elementFromPoint(left + width / 2, top + height / 2) : null;
  return !!hit && (egg.contains(hit) || hit === egg.parentElement || hit === egg.parentElement?.parentElement);
};

export default function NameTags({ ghost, text, name, from, into = document.body }: { into?: HTMLElement; ghost: RefObject<HTMLElement | null>; text: string; name?: string; from?: string }) {
  const own = useRef<HTMLDivElement>(null), rest = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const held = ghost.current, tag = own.current;
    if (!held || !tag) return;
    const follow = () => {
      const egg = held.querySelector("svg")?.getBoundingClientRect();
      if (!egg) return;
      const box = over(tag, egg), dock = document.querySelector("[data-dock]")?.getBoundingClientRect();
      if (dock && meets(box, dock)) box.top = dock.top - box.height - GAP * 2; // the stores at the bottom stay readable
      box.top = Math.max(EDGE, box.top);
      put(tag, box, 0, egg.left + egg.width / 2);
      tag.dataset.on = "yes";
    };
    // Told of in the same picture in which it moves.
    const watch = new MutationObserver(follow);
    watch.observe(held, { attributes: true, attributeFilter: ["style"] });
    follow();
    return () => watch.disconnect();
  }, [ghost, text]);
  useEffect(() => {
    const layer = rest.current;
    if (!layer || !name) return;
    const tags = new Map<Element, HTMLElement>();
    let picture = 0;
    const mark = () => {
      picture = 0;
      const eggs = [...(into.closest("dialog") ?? document).querySelectorAll(`[data-file="${CSS.escape(name)}"]`)].filter((egg) => !ghost.current?.contains(egg) && egg.closest<HTMLElement>("[data-lies]")?.dataset.lies !== from)
        .map((egg) => ({ egg, at: egg.getBoundingClientRect() })).filter(({ egg, at }) => inSight(egg, at)).sort((a, b) => a.at.top - b.at.top || a.at.left - b.at.left);
      for (const [egg, tag] of tags) if (!eggs.some((one) => one.egg === egg)) { tag.remove(); tags.delete(egg); }
      for (const { egg } of eggs) if (!tags.has(egg)) {
        const tag = document.createElement("span"), words = document.createElement("b");
        tag.className = styles.tag;
        words.textContent = name;
        tag.append(words);
        layer.append(tag);
        tags.set(egg, tag);
      }
      const laid: Box[] = [];
      for (const [i, { egg, at }] of eggs.entries()) {
        const tag = tags.get(egg)!, box = over(tag, at), low = box.top;
        let hit: Box | undefined;
        while ((hit = laid.find((one) => meets(one, box)))) box.top = hit.top - box.height - GAP - 1;
        // No room above: under it.
        const under = box.top < EDGE, high = at.bottom + GAP * 2;
        if (under) for (box.top = high; (hit = laid.find((one) => meets(one, box))); ) box.top = hit.top + hit.height + GAP + 1;
        tag.toggleAttribute("data-under", under);
        laid.push(box);
        tag.style.zIndex = `${eggs.length - i}`; // the line of one above goes behind it
        put(tag, box, under ? box.top - high : low - box.top, at.left + at.width / 2);
        tag.dataset.on = "yes";
      }
    };
    const soon = () => { picture ||= requestAnimationFrame(mark); };
    const timer = setInterval(soon, AGAIN);
    window.addEventListener("scroll", soon, true);
    window.addEventListener("resize", soon);
    mark();
    return () => {
      clearInterval(timer);
      cancelAnimationFrame(picture);
      window.removeEventListener("scroll", soon, true);
      window.removeEventListener("resize", soon);
      layer.replaceChildren();
    };
  }, [ghost, name, from, into]);
  return createPortal(<>
    <div ref={rest} className={styles.rest} aria-hidden="true" />
    <div ref={own} className={`${styles.tag} ${styles.own}`} aria-hidden="true"><b>{text}</b></div>
  </>, into);
}