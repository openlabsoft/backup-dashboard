// How fast files may go to the clouds, by the time of day on this PC. Nothing here may need Node: the page uses it too.
export type Slot = { from: string; to: string; mb: number }; // to: not in it any more, and on the next day when it is not after `from`; mb: MB a second
export type Speed = { on: boolean; slots: Slot[]; rest: number | null }; // rest: at all other times; null: as fast as it goes
export const SPEED: Speed = { on: false, slots: [{ from: "09:00", to: "23:00", mb: 10 }], rest: null };
export const SPEEDS = { least: 1, most: 1000, slots: 6 };

const DAY = 24 * 60;
export const minuteOf = (time: string) => { const [h, m] = time.split(":").map(Number); return h * 60 + m; };
// The parts of one day it is made of: one that goes over midnight has two.
export const partsOfDay = ({ from, to }: Pick<Slot, "from" | "to">): [number, number][] => {
  const a = minuteOf(from), b = minuteOf(to) || DAY;
  return a < b ? [[a, b]] : [[0, b], [a, DAY]];
};
// What counts at a minute of the day; null: no limit.
export const speedAt = ({ on, slots, rest }: Speed, minute: number) => (!on ? null : slots.find((s) => partsOfDay(s).some(([a, b]) => minute >= a && minute < b))?.mb ?? rest);

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
function mbOf(value: unknown) {
  const mb = typeof value === "string" && value.trim() ? Number(value) : value;
  if (typeof mb !== "number" || !Number.isInteger(mb) || mb < SPEEDS.least || mb > SPEEDS.most) throw new Error(`속도는 ${SPEEDS.least}~${SPEEDS.most}MB/s`);
  return mb;
}
export function parseSpeed(body: Record<string, unknown>): Speed {
  const { on, slots, rest } = body;
  if (typeof on !== "boolean" || !Array.isArray(slots) || slots.length > SPEEDS.slots) throw new Error("값이 올바르지 않음");
  const all = slots.map((s: Partial<Slot> | null): Slot => {
    if (typeof s?.from !== "string" || typeof s.to !== "string" || !TIME.test(s.from) || !TIME.test(s.to)) throw new Error("시각이 올바르지 않음");
    if (s.from === s.to) throw new Error("시작과 끝 시각이 같음");
    return { from: s.from, to: s.to, mb: mbOf(s.mb) };
  }).sort((a, b) => minuteOf(a.from) - minuteOf(b.from));
  const parts = all.flatMap(partsOfDay).sort((a, b) => a[0] - b[0]);
  if (parts.some(([from], i) => i > 0 && from < parts[i - 1][1])) throw new Error("시간대가 겹침");
  return { on, slots: all, rest: rest === null || rest === undefined || rest === "" ? null : mbOf(rest) };
}
