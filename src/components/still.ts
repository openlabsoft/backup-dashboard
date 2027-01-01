const LONG = 600; // ms, longer than anything takes to open or close

// What is pressed stays where it is on the screen. Whatever closes may make the page shorter, and its end may not come up while somebody looks at it, or all of it would move:
// room is left below, and given back once it is out of sight. Nor may the browser scroll along with what opens and closes.
let timer: ReturnType<typeof setTimeout> | undefined;

function giveBack() {
  if (timer !== undefined || (document.querySelector("main")?.getBoundingClientRect().bottom ?? innerHeight) < innerHeight) return;
  document.body.style.minHeight = "";
  removeEventListener("scroll", giveBack);
}

export function hold(top = scrollY) {
  clearTimeout(timer);
  document.body.style.minHeight = `${Math.floor(top + innerHeight)}px`;
  document.documentElement.style.overflowAnchor = "none";
  addEventListener("scroll", giveBack, { passive: true });
  timer = setTimeout(() => { timer = undefined; document.documentElement.style.overflowAnchor = ""; giveBack(); }, LONG);
}

// The same in a list that scrolls by itself: a point at the end of what is seen keeps it as long as it is.
const points = new WeakMap<Element, HTMLElement>();
function holdList(list: HTMLElement) {
  const seen = () => list.scrollTop + list.clientHeight;
  const point = points.get(list) ?? document.createElement("i");
  const put = () => { point.style.cssText = `position: absolute; left: 0; top: ${Math.floor(seen()) - 1}px; width: 1px; height: 1px; pointer-events: none;`; };
  if (getComputedStyle(list).position === "static") list.style.position = "relative";
  list.style.overflowAnchor = "none";
  put();
  if (points.has(list)) return;
  points.set(list, point);
  list.append(point);
  const fit = () => {
    const end = Math.max(...[...list.children].map((part) => (part === point ? -Infinity : part.getBoundingClientRect().bottom)));
    if (end < list.getBoundingClientRect().top + list.clientHeight) return put();
    point.remove();
    points.delete(list);
    list.removeEventListener("scroll", fit);
  };
  list.addEventListener("scroll", fit, { passive: true });
}

function pressed({ target }: Event) {
  hold();
  const popup = target instanceof Element && target.closest<HTMLElement>("dialog[open]");
  if (!popup || target === popup) return;
  for (let at = target.parentElement; at && at !== popup; at = at.parentElement) if (at.scrollHeight > at.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(at).overflowY)) holdList(at);
}

// For everything that is pressed; what comes later, such as after saving, asks for it itself.
export function still() {
  addEventListener("click", pressed, true);
  addEventListener("change", pressed, true);
}
