import { alarm, onSlept } from "./clock";
import { warn } from "./log";
import { type Data, read, saved, shared } from "./store";

// When a report is to be sent: the program wakes up once for it, also when the PC was off or slept at that time.
export const WAIT = Number(process.env.BACKUP_REPORT_WAIT_MS) || 2 * 60 * 1000; // ms after the program started or the PC woke up: the other PCs connect first
const TICK = 30 * 1000; // before the next try, when it was time and something was in the way

// next: when its time comes or came; none while it is switched off. send: does it, and sees to it that its time is not that any more.
export function reportClock(name: string, next: (data: Data, now: number) => number | undefined, send: (now: number) => Promise<void>) {
  let on = false, awake = Date.now(), tried = 0, busy = false, end: (() => void) | undefined;
  const again = () => void read().then(plan, () => wake(Date.now() + TICK));
  const wake = alarm(() => void look().catch((e) => warn(`${name} not sent:`, (e as Error).message)).then(again));
  function plan(data: Data) {
    if (!on || busy) return; // it is worked out at the end of that
    const now = Date.now(), its = next(data, now);
    if (its === undefined) return wake();
    const at = Math.max(its, awake + WAIT);
    wake(at <= now ? Math.max(now, Math.min(tried, now) + TICK) : at);
  }
  async function look() {
    const now = tried = Date.now();
    if (busy || shared.updating || now - awake < WAIT) return;
    const its = next(await read(), now);
    if (its === undefined || its > now) return;
    busy = true;
    try { await send(now); } finally { busy = false; }
  }
  return {
    start() {
      awake = Date.now();
      if (on) return;
      on = true;
      saved.add(plan);
      end = onSlept((stood) => { if (stood < 0 || stood > 60_000) awake = Date.now(); again(); }); // the PC slept: the other PCs get their time to come back
      again();
    },
    stop() { on = false; saved.delete(plan); end?.(); wake(); },
  };
}
