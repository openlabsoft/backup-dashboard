// Names of new folders, the same rule wherever one is made. Nothing here may need Node.
export const TAKEN = "중복되는 이름 있음"; // what is said when somebody typed one that is there already
const plain = (name: string) => name.trim().normalize("NFC").toLowerCase();

// Windows takes "Test" and "test" for the same name.
export const isTaken = (name: string, there: string[]) => there.some((one) => plain(one) === plain(name));

// The name a new one begins with: as wanted, or with the lowest free number, as Windows does it: "새 폴더", "새 폴더 (2)".
export function freeName(wanted: string, there: string[]) {
  const taken = new Set(there.map(plain));
  if (!taken.has(plain(wanted))) return wanted;
  let n = 2;
  while (taken.has(plain(`${wanted} (${n})`))) n++;
  return `${wanted} (${n})`;
}
