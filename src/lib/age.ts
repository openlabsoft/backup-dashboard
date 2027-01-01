// How long ago a backup was made, in the largest unit alone: 24 hours are a day, and it begins at one minute. Nothing without a date.
export type Age = { n: number; unit: "minute" | "hour" | "day" | "week" | "month" | "year" };

export function ageOf(at: string | null | undefined, now: number): Age | undefined {
  const made = Date.parse(at ?? "");
  if (Number.isNaN(made)) return undefined;
  const minutes = Math.max(1, Math.floor((now - made) / 60_000)), hours = Math.floor(minutes / 60), days = Math.floor(hours / 24);
  if (minutes < 60) return { n: minutes, unit: "minute" };
  if (hours < 24) return { n: hours, unit: "hour" };
  if (days < 7) return { n: days, unit: "day" };
  if (days < 30) return { n: Math.floor(days / 7), unit: "week" };
  if (days < 365) return { n: Math.min(11, Math.floor(days / 30)), unit: "month" };
  return { n: Math.floor(days / 365), unit: "year" };
}