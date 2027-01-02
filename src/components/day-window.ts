// Of a day with real backups, whose times are here, and virtual ones, of which the program only tells how many come before a time: how many of the first n are real ones.
const POINTS = 50; // times asked about at once
export function realOnes(times: number[], before: (times: number[]) => Promise<number[]>) {
  let last: { n: number; own: number } | undefined;
  // Those of which the place, with the virtual ones before them, is within these.
  return async (n: number) => {
    if (last?.n === n) return last.own;
    let low = 0, high = Math.min(n, times.length); // low: that many surely are
    while (low < high) {
      const step = Math.max(1, Math.ceil((high - low) / POINTS)), at = Array.from({ length: Math.ceil((high - low) / step) }, (_, i) => Math.min(high - 1, low + (i + 1) * step - 1));
      const counts = await before(at.map((i) => times[i])), wrong = at.findIndex((i, k) => i + counts[k] >= n);
      if (wrong < 0) low = high; else { high = at[wrong]; if (wrong) low = at[wrong - 1] + 1; if (step === 1) low = high; }
    }
    last = { n, own: low };
    return low;
  };
}
