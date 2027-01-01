// A QR code with the text in it, as rows of dark and light. Bytes, with the second of the four levels of repair (15%), up to version 20: 666 bytes.
const REPAIR = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26]; // bytes of repair in each block, by version
const BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16];
const LEVEL = 0; // the two bits that stand for it

const EXP: number[] = [], LOG: number[] = [];
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x = x & 128 ? (x << 1) ^ 0x11d : x << 1; }
const times = (a: number, b: number) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);

function repairOf(data: number[], many: number): number[] {
  let by = [1];
  for (let i = 0; i < many; i++) { const next = [...by, 0]; by.forEach((n, k) => { next[k + 1] ^= times(n, EXP[i]); }); by = next; }
  const rest = [...data, ...Array<number>(many).fill(0)];
  for (let i = 0; i < data.length; i++) { const lead = rest[i]; by.forEach((n, k) => { rest[i + k] ^= times(n, lead); }); }
  return rest.slice(data.length);
}

const marksAt = (version: number, size: number) => {
  if (version < 2) return [];
  const many = Math.floor(version / 7) + 2, step = Math.ceil((version * 4 + 4) / (many * 2 - 2)) * 2;
  return [6, ...Array.from({ length: many - 1 }, (_, i) => size - 7 - (many - 2 - i) * step)];
};
const roomOf = (version: number) => { // bytes, those of repair too
  let bits = (16 * version + 128) * version + 64;
  if (version > 1) { const many = Math.floor(version / 7) + 2; bits -= (25 * many - 10) * many - 55; if (version > 6) bits -= 36; }
  return bits >> 3;
};
const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0, (_, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];
const signed = (value: number, by: number, bits: number) => { let rest = value; for (let i = 0; i < bits; i++) rest = (rest << 1) ^ ((rest >> (bits - 1)) * by); return (value << bits) | rest; };

// How hard it is to read: long lines, squares, what looks like a corner, and too much of one kind.
function trouble(grid: boolean[][]) {
  const size = grid.length;
  let sum = 0, dark = 0;
  for (const across of [true, false]) for (let a = 0; a < size; a++) {
    const line = Array.from({ length: size }, (_, b) => (across ? grid[a][b] : grid[b][a]));
    for (let b = 0, run = 0; b < size; b++) { run = b && line[b] === line[b - 1] ? run + 1 : 1; if (run === 5) sum += 3; else if (run > 5) sum++; }
    const text = line.map(Number).join("");
    for (const corner of ["10111010000", "00001011101"]) for (let at = text.indexOf(corner); at >= 0; at = text.indexOf(corner, at + 1)) sum += 40;
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    if (grid[y][x]) dark++;
    if (x && y && grid[y][x] === grid[y - 1][x] && grid[y][x] === grid[y][x - 1] && grid[y][x] === grid[y - 1][x - 1]) sum += 3;
  }
  return sum + Math.floor(Math.abs((dark * 20) / size ** 2 - 10)) * 10;
}

export function qr(text: string): boolean[][] {
  const bytes = [...new TextEncoder().encode(text)];
  const version = REPAIR.findIndex((repair, v) => v > 0 && roomOf(v) - repair * BLOCKS[v] >= bytes.length + (v < 10 ? 2 : 3));
  if (version < 0) throw new Error("QR 내용이 너무 김");
  const size = version * 4 + 17, all = roomOf(version), blocks = BLOCKS[version], repair = REPAIR[version], room = all - repair * blocks;
  // What it says: the kind, how long, the text, and filling up to the end.
  const bits: number[] = [], put = (value: number, many: number) => { for (let i = many - 1; i >= 0; i--) bits.push((value >> i) & 1); };
  put(4, 4); put(bytes.length, version < 10 ? 8 : 16);
  for (const one of bytes) put(one, 8);
  put(0, Math.min(4, room * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  for (let fill = 0xec; data.length < room; fill ^= 0xec ^ 0x11) data.push(fill);
  // In blocks with their repair, one byte of each in turn. The last ones may hold one more.
  const short = blocks - (all % blocks), each = Math.floor(all / blocks) - repair;
  let from = 0;
  const parts = Array.from({ length: blocks }, (_, i) => { const part = data.slice(from, (from += each + (i < short ? 0 : 1))); return { part, repair: repairOf(part, repair) }; });
  const said = [...Array.from({ length: each + 1 }, (_, i) => parts.flatMap(({ part }) => (i < part.length ? [part[i]] : []))), ...Array.from({ length: repair }, (_, i) => parts.map((one) => one.repair[i]))].flat();

  // The parts that are the same in all of them.
  const grid = Array.from({ length: size }, () => Array<boolean>(size).fill(false)), taken = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const set = (x: number, y: number, dark: boolean) => { grid[y][x] = dark; taken[y][x] = true; };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
    const far = Math.max(Math.abs(dx), Math.abs(dy)), x = cx + dx, y = cy + dy;
    if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, far !== 2 && far !== 4);
  }
  const marks = marksAt(version, size), last = marks.length - 1;
  marks.forEach((cx, i) => marks.forEach((cy, j) => {
    if ((!i && !j) || (!i && j === last) || (i === last && !j)) return;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));
  const format = (mask: number) => {
    const bits = signed((LEVEL << 3) | mask, 0x537, 10) ^ 0x5412, bit = (i: number) => ((bits >> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  format(0); // keeps the room
  if (version > 6) {
    const bits = signed(version, 0x1f25, 12);
    for (let i = 0; i < 18; i++) { const dark = ((bits >> i) & 1) === 1, a = size - 11 + (i % 3), b = Math.floor(i / 3); set(a, b, dark); set(b, a, dark); }
  }
  // The rest in columns of two, up and down from the right.
  let at = 0;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right = 5;
    for (let i = 0; i < size; i++) for (let k = 0; k < 2; k++) {
      const x = right - k, y = ((right + 1) & 2) === 0 ? size - 1 - i : i;
      if (taken[y][x] || at >= said.length * 8) continue;
      grid[y][x] = ((said[at >> 3] >> (7 - (at & 7))) & 1) === 1;
      at++;
    }
  }
  const turn = (mask: number) => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!taken[y][x] && MASKS[mask](x, y)) grid[y][x] = !grid[y][x]; };
  let best = 0, least = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    turn(mask); format(mask);
    const sum = trouble(grid);
    if (sum < least) { least = sum; best = mask; }
    turn(mask); // twice is as before
  }
  turn(best); format(best);
  return grid;
}
