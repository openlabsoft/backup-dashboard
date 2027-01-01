import { PAGE } from "./pages";

// An answer can have lists inside lists (PCs, cards, disks, files). Keep their
// order and take all the parts from one snapshot, even for a POST or live event.
type Slice = { slot: number; rows: unknown[] };
export function splitLists(value: unknown, omit?: (key: string, item: unknown) => boolean) {
  const later: Slice[] = [];
  let count = 0;
  function encode(item: unknown, wrapper = false): string {
    return JSON.stringify(item, (key, v) => {
      if (omit?.(key, v)) return undefined;
      if (wrapper && key === "rows") { wrapper = false; return v; }
      if (!Array.isArray(v) || v.length < PAGE) return v;
      const slot = count++;
      for (let i = PAGE; i < v.length; i += PAGE) later.push({ slot, rows: v.slice(i, i + PAGE) });
      return v.length === PAGE ? v : v.slice(0, PAGE);
    });
  }
  const first = encode(value), parts: string[] = [];
  for (const piece of later) parts.push(encode(piece, true));
  return { first, parts };
}

// Slots are numbered in serialization order. A peer never supplies a property path.
export function collectLists(first: unknown) {
  const arrays: unknown[][] = [];
  function visit(item: unknown) {
    if (!item || typeof item !== "object") return;
    if (Array.isArray(item)) {
      if (item.length === PAGE) arrays.push(item);
      item.forEach(visit);
    } else Object.values(item).forEach(visit);
  }
  visit(first);
  return ({ slot, rows }: Slice) => {
    if (!Number.isSafeInteger(slot) || !arrays[slot] || !Array.isArray(rows) || rows.length > PAGE) throw new Error("다음 목록의 위치가 올바르지 않음");
    arrays[slot].push(...rows);
    rows.forEach(visit);
  };
}

export function listMessages(value: unknown, omit?: (key: string, item: unknown) => boolean) {
  const { first, parts } = splitLists(value, omit);
  if (!parts.length) return [first];
  return [`{"listStart":${first}}`, ...parts.map((part, i) => `{"listPart":${part},"last":${i === parts.length - 1}}`)];
}

export function receiveLists() {
  let first: Record<string, unknown> | undefined, append: ReturnType<typeof collectLists> | undefined;
  return (message: Record<string, unknown>) => {
    if ("listStart" in message) {
      first = message.listStart as Record<string, unknown>;
      append = collectLists(first);
      return;
    }
    if (!("listPart" in message)) return message;
    if (!append) return;
    append(message.listPart as Slice);
    if (!message.last) return;
    const result = first;
    first = append = undefined;
    return result;
  };
}
