// A sorted list of which one part is here and the other one with the program, which only tells how many there are of each sort. Gives so many rows of both together: the items, and of the others the how manyth they are.
export type Sort<K> = { key: K; many: number };
export function rowsOf<T, K>(own: T[], keyOf: (one: T) => K, sorts: Sort<K>[], order: (a: K, b: K) => number, from: number, take: number): (T | number)[] {
  const rows: (T | number)[] = [];
  let next = 0, at = 0, far = 0;
  const put = (one: T) => { if (at++ >= from && rows.length < take) rows.push(one); };
  for (const { key, many } of sorts) {
    while (next < own.length && order(keyOf(own[next]), key) <= 0) put(own[next++]);
    for (let i = Math.max(0, from - at); i < many && rows.length < take; i++) rows.push(far + i);
    at += many; far += many;
    if (rows.length >= take) return rows;
  }
  while (next < own.length && rows.length < take) put(own[next++]);
  return rows;
}
