// Where a folder really is. disks: the numbers or names of the disks that it lies on; virtual: disks of a virtual PC, two of them can be files on one real disk. host: another computer.
export type Seat = { host: string; share?: string } | { disks: string[]; virtual?: true };

const MADE_UP = /virtual|vbox|qemu|vmware|storage space/i;
// What Windows says of its disks, by the letter of the drive. D: a disk with its number and model, P: which letter is on which disk, L: every letter with its kind, 4 for one in the network.
export function seatsTold(text: string): Map<string, Seat> {
  const models = new Map<string, string>(), on = new Map<string, Set<string>>(), all = new Map<string, Seat>();
  for (const row of text.split(/\r?\n/)) {
    const [what, a = "", b = "", c = ""] = row.split("\t");
    if (what === "D") models.set(a, b);
    if (what === "P") { const nth = /#(\d+)/.exec(a)?.[1]; if (nth) on.set(b, (on.get(b) ?? new Set()).add(nth)); }
    if (what === "L" && b === "4") { const [, host, share] = /^\\\\([^\\]+)\\([^\\]+)/.exec(c) ?? []; if (host) all.set(a, { host, share }); }
  }
  for (const [letter, disks] of on) all.set(letter, { disks: [...disks], ...([...disks].some((nth) => !models.has(nth) || MADE_UP.test(models.get(nth)!)) && { virtual: true as const }) });
  return all;
}
