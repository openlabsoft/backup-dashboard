// Wait only while the page is visible. Catch up once on return instead of
// replaying missed checks. Never cache a response across requests.
const pending = new Set<() => void>();
function changed() {
  for (const sync of [...pending]) sync();
}

export function pollAfter(check: () => void, delay: number, repeat = false) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  function stop() {
    clearTimeout(timer);
    pending.delete(sync);
    if (!pending.size) document.removeEventListener("visibilitychange", changed);
  }
  function run() {
    if (document.hidden || !pending.has(sync)) return;
    if (repeat) timer = setTimeout(run, delay);
    else stop();
    check();
  }
  function sync() {
    clearTimeout(timer);
    if (!document.hidden) run();
  }
  if (!pending.size) document.addEventListener("visibilitychange", changed);
  pending.add(sync);
  if (!document.hidden) timer = setTimeout(run, delay);
  return stop;
}
