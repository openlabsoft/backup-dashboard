const LONG = 600; // ms, longer than anything takes to open or close

// What is pressed stays where it is on the screen. Whatever closes may make the page shorter, and its end may not come up while somebody looks at it, or all of it would move:
// room is left below, and given back once it is out of sight. Nor may the browser scroll along with what opens and closes.
let timer: ReturnType<typeof setTimeout> | undefined;

function giveBack() {
  if (timer !== undefined || (document.querySelector("main")?.getBoundingClientRect().bottom ?? innerHeight) < innerHeight) return;
  document.body.style.minHeight = "";
  removeEventListener("scroll", giveBack);
}

export function hold() {
  clearTimeout(timer);
  document.body.style.minHeight = `${Math.floor(scrollY + innerHeight)}px`;
  document.documentElement.style.overflowAnchor = "none";
  addEventListener("scroll", giveBack, { passive: true });
  timer = setTimeout(() => { timer = undefined; document.documentElement.style.overflowAnchor = ""; giveBack(); }, LONG);
}

// For everything that is pressed; what comes later, such as after saving, asks for it itself.
export function still() {
  addEventListener("click", hold, true);
  addEventListener("change", hold, true);
}
